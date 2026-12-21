import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';

interface Claim { item_id: number; account_id: number }
interface Delivery { name: string; expires_at: Date; remind_at: Date | null; baby_id: string; open_id: string; attempts: number }

@Injectable()
export class ExpiryNotifier implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;
  private readonly logger = new Logger(ExpiryNotifier.name);

  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService, private readonly auth: AuthService) {}

  get templateId() {
    return this.config.get('auth.wechatAppId') && this.config.get('auth.wechatAppSecret')
      ? this.config.get<string>('WECHAT_EXPIRY_TEMPLATE_ID') || null : null;
  }

  onApplicationBootstrap() {
    if (!this.templateId) return;
    this.timer = setInterval(() => void this.drain(), 60000);
    this.timer.unref();
    void this.drain();
  }

  onModuleDestroy() { clearInterval(this.timer); }

  async drain() {
    const template = this.templateId;
    if (this.running || !template) return;
    this.running = true;
    try {
      // After a process crash a request may already have reached WeChat. Require a new grant.
      await this.prisma.expirySubscription.updateMany({
        where: { status: 'SENDING', retryAt: { lt: new Date(Date.now() - 300000) } }, data: { status: 'UNKNOWN' },
      });
      for (let n = 0; n < 100; n++) {
        const [claim] = await this.prisma.$queryRaw<Claim[]>`
          WITH due AS (
            SELECT s.item_id, s.account_id FROM expiry_subscription s
            JOIN opened_item i ON i.id = s.item_id
            JOIN baby_member m ON m.baby_id = i.baby_id AND m.account_id = s.account_id
            JOIN account a ON a.id = s.account_id
            WHERE s.status = 'PENDING' AND s.template_id = ${template} AND s.retry_at <= NOW()
              AND COALESCE(s.remind_at, i.expires_at) <= NOW()
              AND m.status = 'APPROVED' AND a.app_id = ${this.config.get<string>('auth.wechatAppId')}
            ORDER BY COALESCE(s.remind_at, i.expires_at), s.item_id, s.account_id LIMIT 1 FOR UPDATE OF s SKIP LOCKED
          ) UPDATE expiry_subscription s SET status = 'SENDING', retry_at = NOW()
            FROM due WHERE s.item_id = due.item_id AND s.account_id = due.account_id
            RETURNING s.item_id, s.account_id`;
        if (!claim) break;
        await this.deliver(claim, template);
      }
    } catch {
      this.logger.error('到期提醒任务未完成，将在下次扫描时继续');
    } finally { this.running = false; }
  }

  private async deliver(claim: Claim, template: string) {
    await this.prisma.$transaction(async (db) => {
      const [row] = await db.$queryRaw<Delivery[]>`
        SELECT i.name, i.expires_at, s.remind_at, i.baby_id, a.open_id, s.attempts
        FROM opened_item i JOIN expiry_subscription s ON s.item_id = i.id
        JOIN account a ON a.id = s.account_id
        JOIN baby_member m ON m.baby_id = i.baby_id AND m.account_id = s.account_id
        WHERE s.item_id = ${claim.item_id} AND s.account_id = ${claim.account_id} AND s.status = 'SENDING'
          AND s.template_id = ${template} AND COALESCE(s.remind_at, i.expires_at) <= NOW() AND m.status = 'APPROVED'
        FOR UPDATE OF i, m, s`;
      if (!row) return;
      const nameKey = this.config.get<string>('WECHAT_EXPIRY_NAME_KEY') || 'thing1';
      const timeKey = this.config.get<string>('WECHAT_EXPIRY_TIME_KEY') || 'time2';
      const time = new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit',
        ...(timeKey.startsWith('time') && { hour: '2-digit', minute: '2-digit' }),
        timeZone: this.config.get<string>('app.timeZone') || 'Asia/Shanghai',
      }).format(row.expires_at);
      const code = await this.auth.sendSubscription(row.open_id, template,
        'pages/opened-items/index?babyId=' + row.baby_id + (row.remind_at ? '&filter=all' : ''), {
          [nameKey]: { value: Array.from(row.name).slice(0, 20).join('') }, [timeKey]: { value: time },
        }).catch(() => null);
      const attempts = row.attempts + 1;
      const retry = (code === -1 || code === 45009) && attempts < 8;
      const status = retry ? 'PENDING' : code === 0 ? 'SENT' : code === null ? 'UNKNOWN' : 'FAILED';
      await db.expirySubscription.update({
        where: { itemId_accountId: { itemId: claim.item_id, accountId: claim.account_id } },
        data: { status, attempts, retryAt: new Date(Date.now() + (retry ? 60000 * 2 ** attempts : 0)) },
      });
    }, { timeout: 45000 });
  }
}
