import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { dateOnly, LeadTime, reminderKeys, reminderWindow } from './program';
import { leadTimes, VaccinationService } from './vaccination.service';

@Injectable()
export class VaccinationNotifier implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;
  private readonly logger = new Logger(VaccinationNotifier.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly config: ConfigService,
    private readonly vaccination: VaccinationService,
  ) {}

  onApplicationBootstrap() {
    if (!leadTimes.some((days) => this.vaccination.templateId(days))) return;
    this.timer = setInterval(() => void this.drain(), 15_000);
    this.timer.unref();
    void this.drain();
  }

  onModuleDestroy() { clearInterval(this.timer); }

  async drain(at?: Date) {
    const now = at ?? new Date();
    if (this.running) return;
    this.running = true;
    try {
      await this.prisma.vaccinationSubscription.updateMany({
        where: { status: 'SENDING', retryAt: { lt: new Date(+now - 300_000) } },
        data: { status: 'UNKNOWN' },
      });
      for (let count = 0; count < 100; count++) {
        const [claim] = await this.prisma.$queryRaw<{ id: number; baby_id: string }[]>`
          WITH due AS (
            SELECT s.id, p.baby_id FROM vaccination_subscription s
            JOIN vaccination_dose d ON d.id = s.dose_id JOIN vaccination_plan p ON p.id = d.plan_id
            WHERE s.status = 'PENDING' AND s.retry_at <= ${now}
            ORDER BY s.retry_at, s.id LIMIT 1 FOR UPDATE OF s SKIP LOCKED
          ) UPDATE vaccination_subscription s SET status = 'SENDING', retry_at = ${now}
          FROM due WHERE s.id = due.id RETURNING s.id, due.baby_id`;
        if (!claim) break;
        await this.deliver(claim.id, claim.baby_id, at);
      }
    } catch (error) {
      this.logger.error('疫苗提醒扫描失败，将在下次扫描继续', error instanceof Error ? error.stack : undefined);
    } finally {
      this.running = false;
    }
  }

  private messageData(template: string, kind: LeadTime, name: string, number: number, target: string, clock: string): Record<string, { value: string }> {
    const doseText = `第${number}剂`;
    const title = (suffix: string) => Array.from(name).slice(0, 20 - suffix.length).join('') + suffix;
    if (template === this.config.get<string>('WECHAT_VACCINATION_SCHEDULE_TEMPLATE_ID')) {
      // 模板 571。预约只有日期，time6 使用提醒时间，不能推断门诊到诊时刻。
      const label = kind === 0 ? '今日接种' : `接种前${kind}天`;
      return {
        date4: { value: target },
        thing5: { value: title(' ' + doseText) },
        time6: { value: clock },
        thing2: { value: label + '，开始时间为提醒时间' },
      };
    }
    const nameKey = this.config.get<string>(`WECHAT_VACCINATION_${kind}D_NAME_KEY`) || 'thing1';
    const dateKey = this.config.get<string>(`WECHAT_VACCINATION_${kind}D_DATE_KEY`) || 'date2';
    const noteKey = this.config.get<string>(`WECHAT_VACCINATION_${kind}D_NOTE_KEY`) || 'thing3';
    const doseKey = this.config.get<string>(`WECHAT_VACCINATION_${kind}D_DOSE_KEY`);
    const suffix = doseKey ? '' : ' ' + doseText;
    const note = kind === 7 ? '请核对接种证与门诊预约' : kind === 3 ? '备好接种证，可按日常习惯安排洗澡'
      : '今日预约接种，请带接种证及相关证件';
    return {
      [nameKey]: { value: title(suffix) },
      ...(doseKey ? { [doseKey]: { value: doseKey.startsWith('number') ? String(number) : doseText } } : {}),
      [dateKey]: { value: target },
      [noteKey]: { value: note },
    };
  }

  private async deliver(id: number, babyId: string, at?: Date) {
    await this.prisma.$transaction(async (db) => {
      await this.vaccination.lockBaby(db, babyId);
      const row = await db.vaccinationSubscription.findUnique({ where: { id }, include: { account: true, dose: { include: { plan: true } } } });
      if (row?.status !== 'SENDING') return;
      const save = (status: string, attempts = row.attempts, retryAt = new Date()) =>
        db.vaccinationSubscription.update({ where: { id }, data: { status, attempts, retryAt } });
      const member = await db.babyMember.findUnique({
        where: { accountId_babyId: { accountId: row.accountId, babyId } },
      });
      const kind = row.daysBefore as LeadTime;
      const template = this.vaccination.templateId(kind);
      const target = dateOnly(row.targetDate);
      const { dose, accountId } = row;
      const prefs = await db.vaccinationPreference.findUnique({
        where: { planId_accountId: { planId: dose.planId, accountId } },
      });
      if (member?.status !== 'APPROVED' || row.account.appId !== this.config.get('auth.wechatAppId')
        || !template || row.templateId !== template || !dose.appointment || dose.administeredAt
        || dateOnly(dose.appointment) !== target || !prefs) return save('CANCELLED');
      if (dose.plan.paused || !prefs.enabled || !prefs[reminderKeys[kind]]) return save('PAUSED');
      const { start, end, clock } = reminderWindow(target, kind, prefs.time);
      const now = at ?? new Date();
      if (now >= end) return save('EXPIRED');
      if (now < start) return save('PENDING', row.attempts, start);
      const sent = await db.vaccinationSubscription.findFirst({
        where: { doseId: dose.id, accountId, daysBefore: kind, status: { in: ['SENT', 'UNKNOWN'] } },
      });
      if (sent) return save('CANCELLED');
      const data = this.messageData(template, kind, dose.plan.name, dose.number, target, clock);
      const code = await this.auth.sendSubscription(row.account.openId, template,
        `pages/vaccinations/index?babyId=${babyId}&id=${dose.planId}`, data).catch(() => null);
      const attempts = row.attempts + 1;
      return save(code === 0 ? 'SENT' : code === null ? 'UNKNOWN' : 'FAILED', attempts);
    }, { timeout: 45_000 });
  }
}
