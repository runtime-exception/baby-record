import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/exceptions/business.exception';
import { ErrorCode } from '../../common/enums/error-code.enum';
import { FamilyRequest, recordId } from '../auth/family-scope';
import { ExpiryNotifier } from './expiry-notifier';
import { itemData, OpenedItemDto, RescheduleDto, SubscribeDto } from './opened-item.dto';

function missing(): never { throw new BusinessException(ErrorCode.RECORD_NOT_FOUND, '物品不存在或已移除'); }

function scheduledTime(value: string, expiresAt: Date) {
  const date = new Date(value);
  if (!Number.isFinite(+date) || +date <= Date.now() || date > expiresAt) {
    throw new BusinessException(ErrorCode.PARAM_INVALID, '请选择晚于当前时间且不晚于到期时间的提醒');
  }
  return date;
}

@Controller('opened-items')
export class OpenedItemsController {
  constructor(private readonly prisma: PrismaService, private readonly notifier: ExpiryNotifier) {}

  @Get()
  async list(@Req() req: FamilyRequest) {
    const templateId = this.notifier.templateId;
    const rows = await this.prisma.openedItem.findMany({
      where: { babyId: req.babyId }, orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
      include: { subscriptions: { where: { accountId: req.accountId }, select: { status: true, templateId: true, attempts: true, remindAt: true } } },
    });
    const items = rows.map(({ subscriptions: [sub], ...item }) => {
      let notification = 'NONE';
      if (sub && (sub.status === 'SENT' || sub.templateId === templateId)) {
        notification = sub.status === 'PENDING' && sub.attempts > 0 ? 'RETRYING' : sub.status;
      }
      const remindAt = notification !== 'NONE' ? sub.remindAt ?? item.expiresAt : null;
      return { ...item, notification, remindAt, customReminder: notification !== 'NONE' && sub.remindAt !== null };
    });
    return { templateId, items };
  }

  @Post()
  create(@Req() req: FamilyRequest, @Body() dto: OpenedItemDto) {
    return this.prisma.openedItem.create({ data: { babyId: req.babyId, ...itemData(dto) } });
  }

  private async lockItem(db: Prisma.TransactionClient, id: number, babyId: string) {
    const [row] = await db.$queryRaw<{ expires_at: Date }[]>`SELECT expires_at FROM opened_item
      WHERE id = ${id} AND baby_id = ${babyId} FOR UPDATE`;
    return row ?? missing();
  }

  @Patch(':id')
  edit(@Req() req: FamilyRequest, @Param('id') value: string, @Body() dto: OpenedItemDto) {
    const id = recordId(value);
    const data = itemData(dto);
    return this.prisma.$transaction(async (db) => {
      const previous = await this.lockItem(db, id, req.babyId);
      if (+previous.expires_at !== +data.expiresAt) {
        await db.expirySubscription.deleteMany({
          where: { itemId: id, OR: [{ status: { not: 'PENDING' } }, { remindAt: { not: null } }] },
        });
      }
      return db.openedItem.update({ where: { id }, data });
    });
  }

  @Delete(':id')
  async remove(@Req() req: FamilyRequest, @Param('id') value: string) {
    const result = await this.prisma.openedItem.deleteMany({ where: { id: recordId(value), babyId: req.babyId } });
    if (!result.count) missing();
    return { removed: true };
  }

  @Post(':id/subscribe')
  async subscribe(@Req() req: FamilyRequest, @Param('id') value: string, @Body() dto: SubscribeDto) {
    if (req.channel !== 'wechat' || dto.templateId !== this.notifier.templateId) {
      throw new BusinessException(ErrorCode.PARAM_INVALID, '请在小程序重新开启提醒');
    }
    const itemId = recordId(value);
    const accountId = req.accountId;
    await this.prisma.$transaction(async (db) => {
      const item = await this.lockItem(db, itemId, req.babyId);
      const remindAt = dto.remindAt === undefined ? null : scheduledTime(dto.remindAt, item.expires_at);
      const data = { itemId, accountId, templateId: dto.templateId, remindAt };
      await db.expirySubscription.createMany({ data, skipDuplicates: true });
      await db.expirySubscription.updateMany({
        where: { itemId, accountId, OR: [
          { status: { in: ['FAILED', 'UNKNOWN'] } }, { status: 'PENDING', templateId: { not: dto.templateId } },
        ] },
        data: { templateId: dto.templateId, remindAt, status: 'PENDING', attempts: 0, retryAt: new Date() },
      });
    });
    void this.notifier.drain();
    return { subscribed: true };
  }

  @Patch(':id/subscribe')
  async reschedule(@Req() req: FamilyRequest, @Param('id') value: string, @Body() dto: RescheduleDto) {
    const templateId = this.notifier.templateId;
    if (req.channel !== 'wechat' || !templateId) {
      throw new BusinessException(ErrorCode.PARAM_INVALID, '微信到期提醒未配置');
    }
    const itemId = recordId(value);
    await this.prisma.$transaction(async (db) => {
      const item = await this.lockItem(db, itemId, req.babyId);
      const remindAt = scheduledTime(dto.remindAt, item.expires_at);
      const result = await db.expirySubscription.updateMany({
        where: { itemId, accountId: req.accountId, templateId, status: 'PENDING', retryAt: { lte: remindAt } },
        data: { remindAt },
      });
      if (!result.count) throw new BusinessException(ErrorCode.PARAM_INVALID, '提醒状态已变化，请刷新列表后再设置');
    });
    return { subscribed: true };
  }
}
