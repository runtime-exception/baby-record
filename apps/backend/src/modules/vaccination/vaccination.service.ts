import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, VaccinationDose, VaccinationPlan } from '@prisma/client';
import { BusinessException } from '../../common/exceptions/business.exception';
import { ErrorCode } from '../../common/enums/error-code.enum';
import { PrismaService } from '../../prisma/prisma.service';
import type { FamilyRequest } from '../auth/family-scope';
import { localDay } from '../scheduled-tasks/schedule';
import { catalog, dateOnly, displayProgram, estimate, Program, reminderPhase, reminderWindow } from './program';
import type { CreateVaccinationDto, VaccinationSubscribeDto } from './vaccination.dto';

export const leadTimes = [7, 3] as const;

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
  return { next, date, overlap };
}

@Injectable()
export class VaccinationService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  templateId(daysBefore: 7 | 3) {
    if (!this.config.get('auth.wechatAppId') || !this.config.get('auth.wechatAppSecret')) return null;
    return this.config.get<string>(`WECHAT_VACCINATION_${daysBefore}D_TEMPLATE_ID`) || null;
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

  private async cancelStale(db: Prisma.TransactionClient, babyId: string, birth: string) {
    const plans = await this.plans(db, babyId);
    const now = new Date();
    for (const plan of plans) {
      const { date, next } = schedule(plan, plans, birth, now);
      await db.vaccinationSubscription.updateMany({
        where: {
          dose: { planId: plan.id }, status: { in: ['PENDING', 'SENDING'] },
          ...(date && next && !plan.paused ? {
            NOT: { doseId: next.id, targetDate: new Date(date) },
          } : {}),
        },
        data: { status: 'CANCELLED' },
      });
    }
  }

  async reminders(babyId: string, birthday: Date, now: Date) {
    const plans = await this.plans(this.prisma, babyId);
    const birth = dateOnly(birthday);
    const today = localDay(now);
    return plans.flatMap((plan) => {
      if (plan.paused) return [];
      const { next, date } = schedule(plan, plans, birth, now);
      const phase = date && reminderPhase(date, today);
      if (!next || !date || !phase) return [];
      return [{ id: plan.id, name: plan.name, date, phase, number: next.number,
        oral: programOf(plan).doses[next.number - 1].oral ?? false }];
    }).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  }

  async list(req: FamilyRequest) {
    const now = new Date();
    const [baby, plans, subscriptions] = await Promise.all([
      this.prisma.baby.findUniqueOrThrow({ where: { id: req.babyId }, select: { birthday: true } }),
      this.plans(this.prisma, req.babyId),
      this.prisma.vaccinationSubscription.findMany({
        where: { accountId: req.accountId, dose: { plan: { babyId: req.babyId } } },
      }),
    ]);
    const birth = dateOnly(baby.birthday);
    return plans.map((plan) => {
      const { next, date, overlap } = schedule(plan, plans, birth, now);
      const program = programOf(plan);
      return {
        id: plan.id, name: plan.name, paused: plan.paused, overlap, source: program.source, version: program.version,
        completed: plan.doses.filter((dose) => dose.administeredAt).length,
        doses: displayProgram(program).map((rule, index) => {
          const { id, number, administeredAt } = plan.doses[index];
          return { ...rule, id, number, administeredAt };
        }),
        next: next ? {
          doseId: next.id, number: next.number, date, appointment: Boolean(next.appointment),
          phase: date && !plan.paused ? reminderPhase(date, localDay(now)) : null,
          notifications: leadTimes.map((daysBefore) => {
            const templateId = this.templateId(daysBefore);
            const sub = subscriptions.find((item) => item.doseId === next.id && item.daysBefore === daysBefore
              && dateOnly(item.targetDate) === date && (item.templateId === templateId || item.status === 'SENT'));
            const window = date && reminderWindow(date, daysBefore);
            const status = sub?.status === 'PENDING' && sub.attempts ? 'RETRYING' : sub?.status ?? 'NONE';
            const elapsed = window && now >= window.end;
            return {
              daysBefore, templateId, status: elapsed && ['PENDING', 'RETRYING', 'NONE'].includes(status) ? 'EXPIRED' : status,
              canSubscribe: req.channel === 'wechat' && Boolean(templateId && window && now < window.end
                && !plan.paused && !['SENT', 'SENDING', 'PENDING', 'RETRYING'].includes(status)),
            };
          }),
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
      await this.cancelStale(db, req.babyId, birth);
      return plan;
    });
  }

  async pause(req: FamilyRequest, id: number, paused: boolean) {
    return this.prisma.$transaction(async (db) => {
      const birth = await this.lockBaby(db, req.babyId);
      if (!(await db.vaccinationPlan.updateMany({ where: { id, babyId: req.babyId }, data: { paused } })).count) missing();
      await this.cancelStale(db, req.babyId, birth);
      return { id };
    });
  }

  private async findDose(db: Prisma.TransactionClient, req: FamilyRequest, id: number) {
    const dose = await db.vaccinationDose.findFirst({
      where: { id, plan: { babyId: req.babyId } }, include: { plan: { include: { doses: { orderBy: { number: 'asc' } } } } },
    });
    return dose ?? missing();
  }

  appointment(req: FamilyRequest, id: number, date: string | null) {
    return this.prisma.$transaction(async (db) => {
      const birth = await this.lockBaby(db, req.babyId);
      const dose = await this.findDose(db, req, id);
      if (dose.plan.doses.find((item) => !item.administeredAt)?.id !== id) invalid('只能修改下一剂的预约日期');
      const previous = dose.plan.doses[dose.number - 2]?.administeredAt;
      if (date && date < (previous ? localDay(previous) : birth)) invalid('预约日期不能早于上一剂或出生日期');
      await db.vaccinationDose.update({ where: { id }, data: { appointment: date ? new Date(date) : null } });
      await this.cancelStale(db, req.babyId, birth);
      return { id };
    });
  }

  record(req: FamilyRequest, id: number, action: 'create' | 'edit' | 'remove', value?: string) {
    return this.prisma.$transaction(async (db) => {
      const birth = await this.lockBaby(db, req.babyId);
      const dose = await this.findDose(db, req, id);
      const administeredAt = value ? new Date(value) : null;
      const previous = dose.plan.doses[dose.number - 2]?.administeredAt;
      const following = dose.plan.doses[dose.number]?.administeredAt;
      if (action === 'create') {
        if (dose.administeredAt && +dose.administeredAt === Number(administeredAt)) return { id };
        if (dose.plan.doses.find((item) => !item.administeredAt)?.id !== id) invalid('接种进度已更新，请重新选择剂次');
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
      await this.cancelStale(db, req.babyId, birth);
      return { id };
    });
  }

  subscribe(req: FamilyRequest, id: number, dto: VaccinationSubscribeDto) {
    const { daysBefore, templateId, targetDate } = dto;
    if (req.channel !== 'wechat' || templateId !== this.templateId(daysBefore)) invalid('请在小程序重新开启提醒');
    return this.prisma.$transaction(async (db) => {
      const birth = await this.lockBaby(db, req.babyId);
      const now = new Date();
      const current = await this.currentReminder(db, req.babyId, birth, id, now);
      const { start, end } = reminderWindow(targetDate, daysBefore);
      if (!current || current.date !== targetDate || now >= end) invalid('接种计划已更新，请重新选择提醒');
      const key = { doseId: id, accountId: req.accountId, daysBefore, targetDate: new Date(targetDate) };
      const existing = await db.vaccinationSubscription.findUnique({
        where: { doseId_accountId_daysBefore_targetDate: key },
      });
      const data = { templateId, status: 'PENDING', attempts: 0, retryAt: start };
      if (!existing) await db.vaccinationSubscription.create({ data: { ...key, ...data } });
      else if (['FAILED', 'UNKNOWN', 'CANCELLED', 'EXPIRED'].includes(existing.status)
        || (existing.status !== 'SENT' && existing.templateId !== templateId)) {
        await db.vaccinationSubscription.update({ where: { id: existing.id }, data });
      }
      return { subscribed: true };
    });
  }

  async currentReminder(db: Prisma.TransactionClient, babyId: string, birth: string, doseId: number, now: Date) {
    const plans = await this.plans(db, babyId);
    const plan = plans.find((item) => !item.paused && item.doses.some((dose) => dose.id === doseId));
    if (!plan) return null;
    const current = schedule(plan, plans, birth, now);
    if (current.next?.id !== doseId || !current.date) return null;
    return { date: current.date, name: plan.name, planId: plan.id, number: current.next.number };
  }
}
