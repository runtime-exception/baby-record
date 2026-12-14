import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { dateOnly, reminderWindow } from './program';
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
    this.timer = setInterval(() => void this.drain(), 60_000);
    this.timer.unref();
    void this.drain();
  }

  onModuleDestroy() { clearInterval(this.timer); }

  async drain(now = new Date()) {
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
        await this.deliver(claim.id, claim.baby_id, now);
      }
    } catch (error) {
      this.logger.error('疫苗提醒扫描失败，将在下次扫描继续', error instanceof Error ? error.stack : undefined);
    } finally {
      this.running = false;
    }
  }

  private async deliver(id: number, babyId: string, now: Date) {
    await this.prisma.$transaction(async (db) => {
      const birth = await this.vaccination.lockBaby(db, babyId);
      const row = await db.vaccinationSubscription.findUnique({ where: { id }, include: { account: true } });
      if (row?.status !== 'SENDING') return;
      const save = (status: string, attempts = row.attempts, retryAt = new Date()) =>
        db.vaccinationSubscription.update({ where: { id }, data: { status, attempts, retryAt } });
      const member = await db.babyMember.findUnique({
        where: { accountId_babyId: { accountId: row.accountId, babyId } },
      });
      const kind = row.daysBefore === 7 ? 7 : 3;
      const template = this.vaccination.templateId(kind);
      const target = dateOnly(row.targetDate);
      const current = await this.vaccination.currentReminder(db, babyId, birth, row.doseId, now);
      if (member?.status !== 'APPROVED' || row.account.appId !== this.config.get('auth.wechatAppId')
        || !template || row.templateId !== template || current?.date !== target) {
        return save('CANCELLED');
      }
      const { start, end } = reminderWindow(target, kind);
      if (now >= end) return save('EXPIRED');
      if (now < start) return save('PENDING', row.attempts, start);
      const nameKey = this.config.get<string>(`WECHAT_VACCINATION_${kind}D_NAME_KEY`) || 'thing1';
      const dateKey = this.config.get<string>(`WECHAT_VACCINATION_${kind}D_DATE_KEY`) || 'date2';
      const noteKey = this.config.get<string>(`WECHAT_VACCINATION_${kind}D_NOTE_KEY`) || 'thing3';
      const suffix = ` 第${current.number}剂`;
      const note = kind === 7 ? '请核对接种证与门诊预约' : '备好接种证，可按日常习惯安排洗澡';
      const code = await this.auth.sendSubscription(row.account.openId, template,
        `pages/vaccinations/index?babyId=${babyId}&id=${current.planId}`, {
          [nameKey]: { value: Array.from(current.name).slice(0, 20 - suffix.length).join('') + suffix },
          [dateKey]: { value: dateKey.startsWith('time') ? target + ' 09:00' : target },
          [noteKey]: { value: note },
        }).catch(() => null);
      const attempts = row.attempts + 1;
      if ((code === -1 || code === 45009) && attempts < 8) {
        return save('PENDING', attempts, new Date(+now + 60_000 * 2 ** attempts));
      }
      return save(code === 0 ? 'SENT' : code === null ? 'UNKNOWN' : 'FAILED', attempts);
    }, { timeout: 45_000 });
  }
}
