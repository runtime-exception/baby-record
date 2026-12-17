import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, VaccinationDose, VaccinationPlan } from '@prisma/client';
import { BusinessException } from '../../common/exceptions/business.exception';
import { ErrorCode } from '../../common/enums/error-code.enum';
import { PrismaService } from '../../prisma/prisma.service';
import type { FamilyRequest } from '../auth/family-scope';
import { localDay } from '../scheduled-tasks/schedule';
import { catalog, dateOnly, displayProgram, estimate, Program, LeadTime, reminderKeys, reminderPhase, reminderWindow } from './program';
import type { CreateVaccinationDto, EditVaccinationPlanDto, VaccinationPreferenceDto, VaccinationSubscribeDto } from './vaccination.dto';

export const leadTimes = [7, 3, 0] as const;
const defaults = { enabled: false, week: true, prepare: true, today: true, time: '08:00' };
const finalStates = ['SENT', 'UNKNOWN', 'SENDING'];

type Plan = VaccinationPlan & { doses: VaccinationDose[] };
type Schedule = { next: VaccinationDose | undefined; date: string | null; overlap: boolean };
const programOf = (plan: VaccinationPlan) => plan.program as Program;

function invalid(message: string): never {
  throw new BusinessException(ErrorCode.PARAM_INVALID, message);
}

function missing(): never {
  throw new BusinessException(ErrorCode.RECORD_NOT_FOUND, '疫苗计划或接种记录不存在');
}

function schedule(plan: Plan, plans: Plan[], birth: string, now: Date): Schedule {
  const next = plan.doses.find((dose) => !dose.administeredAt);
  const components = programOf(plan).components;
  const overlap = Boolean(components?.some((component) => plans.some((other) =>
    other.id !== plan.id && !other.paused && programOf(other).components?.includes(component))));
  if (!next) return { next, date: null, overlap };
  const rule = programOf(plan).doses[next.number - 1];
  const actual = plan.doses.slice(0, next.number - 1).flatMap((dose) => dose.administeredAt ? [dose.administeredAt] : []);
  const last = actual.at(-1);
  const earliestAppointment = last ? localDay(last) : birth;
  const appointment = next.appointment && dateOnly(next.appointment);
  const date = appointment ? (appointment >= earliestAppointment ? appointment : null)
    : overlap ? null : estimate(rule, birth, actual, localDay(now));
  const following = plan.doses.slice(next.number).find((item) => item.administeredAt)?.administeredAt;
  return { next, date: following && date && date > localDay(following) ? null : date, overlap };
}

@Injectable()
export class VaccinationService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  templateId(daysBefore: LeadTime) {
    if (!this.config.get('auth.wechatAppId') || !this.config.get('auth.wechatAppSecret')) return null;
    return this.config.get<string>(`WECHAT_VACCINATION_${daysBefore}D_TEMPLATE_ID`)
      || this.config.get<string>('WECHAT_VACCINATION_SCHEDULE_TEMPLATE_ID') || null;
  }

  templates() {
    return catalog.map(({ key, name, category, source, version, doses }) =>
      ({ key, name, category, source, version, doses: displayProgram({ doses }) }));
  }

  async lockBaby(db: Prisma.TransactionClient, babyId: string) {
    const [baby] = await db.$queryRaw<{ birthday: Date }[]>`SELECT birthday FROM baby WHERE id = ${babyId} FOR UPDATE`;
    return baby ? dateOnly(baby.birthday) : missing();
  }

  private plans(db: Prisma.TransactionClient, babyId: string) {
    return db.vaccinationPlan.findMany({
      where: { babyId }, orderBy: { id: 'asc' }, include: { doses: { orderBy: { number: 'asc' } } },
    });
  }

  async preferences(req: FamilyRequest, planId: number, dto: VaccinationPreferenceDto) {
    return this.prisma.$transaction(async (db) => {
      await this.lockBaby(db, req.babyId);
      const plan = await db.vaccinationPlan.findFirst({ where: { id: planId, babyId: req.babyId } });
      if (!plan) missing();
      const key = { planId, accountId: req.accountId };
      await db.vaccinationPreference.upsert({ where: { planId_accountId: key }, create: { ...key, ...dto }, update: dto });
      await this.reschedule(db, planId, req.accountId);
      return { id: planId };
    });
  }

  private async reschedule(db: Prisma.TransactionClient, planId: number, accountId?: number) {
    const plan = await db.vaccinationPlan.findUniqueOrThrow({
      where: { id: planId },
      include: {
        preferences: { where: { accountId } },
        doses: { include: { subscriptions: { where: { accountId } } } },
      },
    });
    const now = new Date();
    for (const dose of plan.doses) {
      for (const row of dose.subscriptions) {
        if (!['PENDING', 'PAUSED'].includes(row.status)) continue;
        const kind = row.daysBefore as LeadTime;
        const prefs = plan.preferences.find((item) => item.accountId === row.accountId) ?? defaults;
        const target = dose.appointment;
        const update = (status: string, retryAt?: Date) => db.vaccinationSubscription.update({
          where: { id: row.id }, data: { status, retryAt },
        });
        if (dose.administeredAt || !target || row.templateId !== this.templateId(kind)) {
          await update('CANCELLED');
          continue;
        }
        const { start } = reminderWindow(dateOnly(target), kind, prefs.time);
        const active = prefs.enabled && prefs[reminderKeys[kind]] && !plan.paused;
        const status = start <= now ? 'EXPIRED' : active ? 'PENDING' : 'PAUSED';
        if (+target === +row.targetDate) {
          if (status === 'EXPIRED' && active && row.status === 'PENDING' && +start === +row.retryAt) continue;
          if (status !== row.status || +start !== +row.retryAt) await update(status, start);
          continue;
        }
        await update('CANCELLED');
        const sameKind = dose.subscriptions.filter((item) =>
          item.accountId === row.accountId && item.daysBefore === kind);
        if (sameKind.some((item) => finalStates.includes(item.status))) continue;
        const prior = sameKind.find((item) => +item.targetDate === +target);
        const data = { status, retryAt: start, attempts: 0, templateId: row.templateId };
        if (prior) await db.vaccinationSubscription.update({ where: { id: prior.id }, data });
        else await db.vaccinationSubscription.create({ data: {
          ...data, doseId: dose.id, accountId: row.accountId, daysBefore: kind, targetDate: target,
        } });
      }
    }
  }

  async reminders(babyId: string, birthday: Date, now: Date) {
    const plans = await this.plans(this.prisma, babyId);
    const birth = dateOnly(birthday);
    const today = localDay(now);
    return plans.flatMap((plan) => {
      if (plan.paused) return [];
      const { next, date: estimateDate } = schedule(plan, plans, birth, now);
      return plan.doses.flatMap((dose) => {
        if (dose.administeredAt) return [];
        const date = dose.appointment ? dateOnly(dose.appointment) : dose.id === next?.id ? estimateDate : null;
        if (!date) return [];
        const daysLeft = (Date.parse(date) - Date.parse(today)) / 86400000;
        if (daysLeft > 7 || (!dose.appointment && daysLeft > 0)) return [];
        return [{ id: plan.id, doseId: dose.id, name: plan.name, date, daysLeft,
          phase: dose.appointment ? reminderPhase(date, today) : 'unbooked', number: dose.number,
          oral: programOf(plan).doses[dose.number - 1].oral ?? false }];
      });
    }).sort((a, b) => a.daysLeft - b.daysLeft || a.doseId - b.doseId);
  }

  async list(req: FamilyRequest) {
    const now = new Date();
    const [baby, plans, subscriptions, preferences] = await Promise.all([
      this.prisma.baby.findUniqueOrThrow({ where: { id: req.babyId }, select: { birthday: true } }),
      this.plans(this.prisma, req.babyId),
      this.prisma.vaccinationSubscription.findMany({
        where: { accountId: req.accountId, dose: { plan: { babyId: req.babyId } } },
      }),
      this.prisma.vaccinationPreference.findMany({
        where: { accountId: req.accountId, plan: { babyId: req.babyId } },
        select: { planId: true, enabled: true, week: true, prepare: true, today: true, time: true },
      }),
    ]);
    const birth = dateOnly(baby.birthday);
    return plans.map((plan) => {
      const { next, date, overlap } = schedule(plan, plans, birth, now);
      const program = programOf(plan);
      const settings = preferences.find((item) => item.planId === plan.id) ?? defaults;
      // 缩减时保留原计划中的推荐规则，重新加回针次时仍能使用。
      const doses = displayProgram(program).slice(0, plan.doses.length).map((rule, index) => {
        const { id, number, administeredAt, appointment } = plan.doses[index];
        const target = appointment && dateOnly(appointment);
        const notifications = !target || administeredAt ? [] : leadTimes.map((daysBefore) => {
          const templateId = this.templateId(daysBefore);
          const rows = subscriptions.filter((item) => item.doseId === id && item.daysBefore === daysBefore);
          const sub = rows.find((item) => finalStates.includes(item.status)) ??
            rows.find((item) => dateOnly(item.targetDate) === target && item.templateId === templateId);
          const window = reminderWindow(target, daysBefore, settings.time);
          const enabled = settings[reminderKeys[daysBefore]];
          let status = sub?.status ?? 'NONE';
          if (!finalStates.includes(status) && window.end <= now) status = 'EXPIRED';
          const canSubscribe = req.channel === 'wechat' && !!templateId && !plan.paused && enabled
            && now < window.start && !['PENDING', 'PAUSED', ...finalStates].includes(status);
          return { daysBefore, templateId, status, canSubscribe, scheduled: window.local,
            active: enabled && settings.enabled && !plan.paused && status === 'PENDING' && window.end > now };
        });
        return { ...rule, id, number, administeredAt, appointment: target,
          expired: !!target && target < localDay(now) && !administeredAt,
          dueToday: target === localDay(now) && !administeredAt, notifications };
      });
      return {
        id: plan.id, name: plan.name, paused: plan.paused, overlap, source: program.source, version: program.version,
        completed: plan.doses.filter((dose) => dose.administeredAt).length, doses, settings,
        next: next ? {
          doseId: next.id, number: next.number, date, appointment: Boolean(next.appointment),
          phase: date && !plan.paused ? reminderPhase(date, localDay(now)) : null,
          notifications: doses[next.number - 1].notifications,
        } : null,
      };
    });
  }

  create(req: FamilyRequest, dto: CreateVaccinationDto) {
    const template = dto.templateKey ? catalog.find(({ key }) => key === dto.templateKey) : undefined;
    if (dto.templateKey && !template) invalid('请选择有效的疫苗预设');
    const name = template?.name ?? dto.name?.trim();
    const count = template?.doses.length ?? dto.doseCount;
    if (!name || !count || (!template && (dto.intervals?.length ?? 0) > count - 1)) {
      invalid('请填写疫苗名称、剂数和对应间隔');
    }
    if (dto.intervals?.some((interval) => (interval.amount !== undefined) !== (interval.unit !== undefined) || (interval.amount && (
      (interval.unit === 'month' && interval.amount > 120) ||
      (interval.unit === 'week' && interval.amount > 520))))) invalid('剂次间隔请填写在 10 年以内');
    const program: Program = template
      ? { doses: template.doses, source: template.source, version: template.version, components: template.components }
      : { doses: Array.from({ length: count }, (_, index) => {
        const interval = dto.intervals?.[index - 1];
        return { label: '', ...(interval?.amount && interval.unit && { limits: [{ from: index, min: { amount: interval.amount, unit: interval.unit } }] }) };
      }) };
    const planKey = template?.key ?? 'custom:' + name.normalize('NFKC').toLowerCase();
    return this.prisma.$transaction(async (db) => {
      const birth = await this.lockBaby(db, req.babyId);
      if (dto.firstDate && dto.firstDate < birth) invalid('首针日期不能早于宝宝出生日期');
      const where = { babyId: req.babyId, planKey };
      const existing = await db.vaccinationPlan.findUnique({ where: { babyId_planKey: where } });
      if (existing) return { id: existing.id };
      const plan = await db.vaccinationPlan.create({
        data: {
          ...where, name, program: JSON.parse(JSON.stringify(program)),
          doses: { create: program.doses.map((_, index) => ({
            number: index + 1, appointment: index === 0 && dto.firstDate ? new Date(dto.firstDate) : null,
          })) },
        },
        select: { id: true },
      });
      return plan;
    });
  }

  editPlan(req: FamilyRequest, id: number, dto: EditVaccinationPlanDto) {
    return this.prisma.$transaction(async (db) => {
      const birth = await this.lockBaby(db, req.babyId);
      const plan = await db.vaccinationPlan.findFirst({
        where: { id, babyId: req.babyId }, include: { doses: { orderBy: { number: 'asc' } } },
      });
      if (!plan) return missing();
      const name = dto.name.trim();
      const planKey = plan.planKey.startsWith('custom:') ? 'custom:' + name.normalize('NFKC').toLowerCase() : plan.planKey;
      if (name !== plan.name && await db.vaccinationPlan.findFirst({
        where: { babyId: req.babyId, id: { not: id }, OR: [{ name }, { planKey }] },
      })) invalid('已有同名疫苗计划');
      const current = plan.doses.length;
      const total = dto.doseCount ?? current;
      if (dto.originalDoseCount !== undefined && dto.originalDoseCount !== current) {
        invalid('接种针数已变更，请刷新后重试');
      }
      if (dto.addedAppointments && dto.addedAppointments.length !== Math.max(0, total - current)) {
        invalid('新增预约与针数不一致');
      }
      if (total < current) {
        if (plan.doses.some(dose => dose.administeredAt)) invalid('已有接种记录，只能在末尾追加针次');
        if (plan.doses.slice(total).some(dose => dose.appointment)) invalid('请先取消末尾针次的预约');
        plan.doses = plan.doses.slice(0, total);
      }
      const changes = new Map(dto.appointments.map(item => [item.doseId, item.date]));
      if (changes.size !== dto.appointments.length) invalid('预约针次重复');
      const changed = plan.doses.filter(dose => changes.has(dose.id));
      if (changed.length !== changes.size) invalid('针次已变更，请刷新后重试');
      // 先合并所有修改，再校验最终顺序，允许多针一起提前或延后。
      for (const dose of changed) {
        const date = changes.get(dose.id);
        dose.appointment = date ? new Date(date) : null;
      }
      for (const dose of changed) {
        this.validateAppointment(plan.doses, dose, changes.get(dose.id) ?? null, birth);
      }
      const program = programOf(plan);
      if (total < current) {
        await db.vaccinationDose.deleteMany({ where: { planId: id, number: { gt: total } } });
      }
      for (let number = current + 1; number <= total; number++) {
        const date = dto.addedAppointments?.[number - current - 1]?.date ?? null;
        const dose = await db.vaccinationDose.create({
          data: { planId: id, number, appointment: date ? new Date(date) : null },
        });
        this.validateAppointment(plan.doses, dose, date, birth);
        plan.doses.push(dose);
        // 超出原计划的针次不推算推荐年龄或间隔。
        if (number > program.doses.length) program.doses.push({ label: '', oral: !!program.doses.at(-1)?.oral });
      }
      await db.vaccinationPlan.update({ where: { id }, data: {
        name, planKey, ...(total > current && { program: program as Prisma.InputJsonValue }),
      } });
      for (const { id: doseId, appointment } of changed) {
        await db.vaccinationDose.update({ where: { id: doseId }, data: { appointment } });
      }
      if (changed.length || total !== current) await this.reschedule(db, id);
      return { id };
    });
  }

  deletePlan(req: FamilyRequest, id: number) {
    return this.prisma.$transaction(async (db) => {
      await this.lockBaby(db, req.babyId);
      // 针次（含接种记录、预约）、订阅和提醒偏好由外键级联删除。
      const result = await db.vaccinationPlan.deleteMany({ where: { id, babyId: req.babyId } });
      if (!result.count) missing();
      return { id };
    });
  }

  async pause(req: FamilyRequest, id: number, paused: boolean) {
    return this.prisma.$transaction(async (db) => {
      await this.lockBaby(db, req.babyId);
      if (!(await db.vaccinationPlan.updateMany({ where: { id, babyId: req.babyId }, data: { paused } })).count) missing();
      await this.reschedule(db, id);
      return { id };
    });
  }

  private async findDose(db: Prisma.TransactionClient, req: FamilyRequest, id: number) {
    const dose = await db.vaccinationDose.findFirst({
      where: { id, plan: { babyId: req.babyId } }, include: { plan: { include: { doses: { orderBy: { number: 'asc' } } } } },
    });
    return dose ?? missing();
  }

  private validateAppointment(doses: VaccinationDose[], dose: VaccinationDose, date: string | null, birth: string) {
    if (dose.administeredAt) invalid('已接种的剂次不可调整预约');
    if (date && date < birth) invalid('预约日期不能早于出生日期');
    if (date) for (const other of doses) {
      const day = other.administeredAt ? localDay(other.administeredAt) : other.appointment && dateOnly(other.appointment);
      if (day && ((other.number < dose.number && day > date) || (other.number > dose.number && day < date))) {
        invalid('预约日期须符合各剂次的先后顺序');
      }
    }
  }

  appointment(req: FamilyRequest, id: number, date: string | null) {
    return this.prisma.$transaction(async (db) => {
      const birth = await this.lockBaby(db, req.babyId);
      const dose = await this.findDose(db, req, id);
      this.validateAppointment(dose.plan.doses, dose, date, birth);
      await db.vaccinationDose.update({ where: { id }, data: { appointment: date ? new Date(date) : null } });
      await this.reschedule(db, dose.planId);
      return { id };
    });
  }

  record(req: FamilyRequest, id: number, action: 'create' | 'edit' | 'remove', value?: string) {
    return this.prisma.$transaction(async (db) => {
      const birth = await this.lockBaby(db, req.babyId);
      const dose = await this.findDose(db, req, id);
      const administeredAt = value ? new Date(value) : null;
      const previous = dose.plan.doses.slice(0, dose.number - 1).filter((item) => item.administeredAt).at(-1)?.administeredAt;
      const following = dose.plan.doses.slice(dose.number).find((item) => item.administeredAt)?.administeredAt;
      if (action === 'create') {
        if (dose.administeredAt && +dose.administeredAt === Number(administeredAt)) return { id };
        if (dose.administeredAt) invalid('接种进度已更新，请重新选择剂次');
      } else if (!dose.administeredAt) {
        missing();
      }
      if (action === 'remove' && following) invalid('请从最近一剂开始撤销');
      if (administeredAt && (!Number.isFinite(+administeredAt) || +administeredAt > Date.now()
        || localDay(administeredAt) < birth || (previous && administeredAt < previous)
        || (following && administeredAt > following))) {
        invalid('接种时间须介于宝宝出生、相邻剂次和当前时间之间');
      }
      const membership = await db.babyMember.findUnique({
        where: { accountId_babyId: { accountId: req.accountId, babyId: req.babyId } },
      });
      if (membership?.status !== 'APPROVED' || !membership.creatorId) missing();
      await db.vaccinationDose.update({
        where: { id },
        data: {
          administeredAt,
          createdTime: action === 'create' ? new Date() : action === 'remove' ? null : dose.createdTime,
          updatedTime: action === 'edit' ? new Date() : null,
          creatorId: action === 'create' ? membership.creatorId : action === 'remove' ? null : dose.creatorId },
      });
      await this.reschedule(db, dose.planId);
      return { id };
    });
  }

  subscribe(req: FamilyRequest, id: number, dto: VaccinationSubscribeDto) {
    const { daysBefore, templateId, targetDate } = dto;
    if (req.channel !== 'wechat' || templateId !== this.templateId(daysBefore)) invalid('请在小程序重新开启提醒');
    return this.prisma.$transaction(async (db) => {
      await this.lockBaby(db, req.babyId);
      const dose = await this.findDose(db, req, id);
      const owner = { planId: dose.planId, accountId: req.accountId };
      const prefs = await db.vaccinationPreference.findUnique({ where: { planId_accountId: owner } }) ?? defaults;
      const { start } = reminderWindow(targetDate, daysBefore, prefs.time);
      if (dose.administeredAt || dose.plan.paused || !dose.appointment || dateOnly(dose.appointment) !== targetDate
        || !prefs[reminderKeys[daysBefore]] || start <= new Date()) invalid('接种计划或提醒时间已更新，请重新选择提醒');
      const kind = { doseId: id, accountId: req.accountId, daysBefore };
      const prior = await db.vaccinationSubscription.findFirst({
        where: { ...kind, status: { in: finalStates } },
      });
      if (prior) invalid('该提醒已发送或正在确认结果');
      const key = { ...kind, targetDate: new Date(targetDate) };
      const data = { templateId, status: 'PENDING', attempts: 0, retryAt: start };
      await db.vaccinationSubscription.upsert({
        where: { doseId_accountId_daysBefore_targetDate: key }, create: { ...key, ...data }, update: data,
      });
      await db.vaccinationPreference.upsert({
        where: { planId_accountId: owner }, create: { ...owner, enabled: true }, update: { enabled: true },
      });
      if (!prefs.enabled) await this.reschedule(db, dose.planId, req.accountId);
      return { subscribed: true };
    });
  }
}
