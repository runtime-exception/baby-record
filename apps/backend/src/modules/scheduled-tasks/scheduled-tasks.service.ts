import { HttpStatus, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Prisma, ScheduledTask, UserRole } from '@prisma/client';
import { PaginationDto, PaginatedResult } from '../../common/dto/pagination.dto';
import { ErrorCode } from '../../common/enums/error-code.enum';
import { BusinessException } from '../../common/exceptions/business.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { FamilyRequest } from '../auth/family-scope';
import { FeedingService } from '../feeding/feeding.service';
import { SupplementService } from '../supplement/supplement.service';
import { localDay, nextOccurrence, subsequentOccurrence } from './schedule';
import { ScheduledTaskDto } from './scheduled-task.dto';

const taskDetails = {
  baby: { select: { name: true } },
  creator: { select: { name: true, role: true } },
} as const;
type TaskDetails = Prisma.ScheduledTaskGetPayload<{ include: typeof taskDetails }>;
type Member = { creatorId: number | null; isAdmin: boolean };
type TaskContent = Pick<ScheduledTask, 'kind' | 'supplementConfigId' | 'foodIds' | 'amount' | 'unit' | 'remark'>;

@Injectable()
export class ScheduledTasksService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ScheduledTasksService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly feeding: FeedingService,
    private readonly supplements: SupplementService,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.runDue(), 60_000);
    this.timer.unref();
    void this.runDue();
  }

  onModuleDestroy() { clearInterval(this.timer); }

  async list(req: FamilyRequest) {
    const member = await this.member(this.prisma, req.babyId, req.accountId);
    const tasks = await this.prisma.scheduledTask.findMany({ where: { babyId: req.babyId }, include: taskDetails });
    return tasks.sort((a, b) => Number(!a.nextRunAt) - Number(!b.nextRunAt) || a.time.localeCompare(b.time) || a.id - b.id)
      .map((task) => this.view(task, req.accountId, member));
  }

  async detail(req: FamilyRequest, id: number) {
    const member = await this.member(this.prisma, req.babyId, req.accountId);
    return this.view(await this.find(this.prisma, req.babyId, id), req.accountId, member);
  }

  async runs(req: FamilyRequest, id: number, page: PaginationDto) {
    const where = { taskId: id, task: { babyId: req.babyId } };
    await this.find(this.prisma, req.babyId, id);
    const [list, total] = await this.prisma.$transaction([
      this.prisma.scheduledTaskRun.findMany({ where, orderBy: { localDate: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.scheduledTaskRun.count({ where }),
    ]);
    return new PaginatedResult(list.map(({ snapshot, ...run }) => ({ ...run, snapshot: snapshot as RunSnapshot })), total, page.page, page.pageSize);
  }

  create(req: FamilyRequest, dto: ScheduledTaskDto) {
    return this.prisma.$transaction(async (db) => {
      const member = await this.member(db, req.babyId, req.accountId, true);
      if (!member.creatorId) throw new BusinessException(ErrorCode.IDENTITY_REQUIRED);
      const content = this.content(dto);
      const label = await this.resolveLabel(db, req.babyId, content);
      const task = await db.scheduledTask.create({
        data: { ...content, babyId: req.babyId, creatorAccountId: req.accountId, creatorId: member.creatorId,
          time: dto.time, label, nextRunAt: nextOccurrence(dto.time, new Date()) },
        include: taskDetails,
      });
      return this.view(task, req.accountId, member);
    });
  }

  edit(req: FamilyRequest, id: number, dto: ScheduledTaskDto) {
    return this.change(req, id, async (db, task) => {
      const content = this.content(dto);
      const label = await this.resolveLabel(db, req.babyId, content);
      const nextRunAt = task.nextRunAt && task.time !== dto.time
        ? await this.nextAvailable(db, id, dto.time) : task.nextRunAt;
      return { ...content, label, time: dto.time, nextRunAt };
    });
  }

  setActive(req: FamilyRequest, id: number, active: boolean) {
    return this.change(req, id, async (db, task) => {
      if (active === Boolean(task.nextRunAt)) return {};
      if (!active) return { nextRunAt: null, pauseReason: null };
      await this.checkCreator(db, task);
      const label = await this.resolveLabel(db, req.babyId, task);
      return { nextRunAt: await this.nextAvailable(db, id, task.time), pauseReason: null, label };
    });
  }

  async runDue(now = new Date()) {
    if (this.running) return;
    this.running = true;
    try {
      let afterId = 0;
      for (;;) {
        const due = await this.prisma.scheduledTask.findMany({
          where: { id: { gt: afterId }, nextRunAt: { lte: now } }, orderBy: { id: 'asc' }, take: 100, select: { id: true },
        });
        if (!due.length) break;
        for (const { id } of due) {
          try {
            await this.prisma.$transaction(async (db) => {
              const [locked] = await db.$queryRaw<{ id: number }[]>`SELECT id FROM scheduled_task
                WHERE id = ${id} AND next_run_at <= ${now} FOR UPDATE SKIP LOCKED`;
              if (!locked) return;
              const task = await db.scheduledTask.findUniqueOrThrow({ where: { id }, include: taskDetails });
              await this.execute(db, task, now);
            });
          } catch (error) {
            this.logger.error(`定时任务 ${id} 写入失败，将在下次扫描时重试`, error instanceof Error ? error.stack : undefined);
          }
          afterId = id;
        }
      }
    } catch (error) {
      this.logger.error('读取定时任务失败，将在下次扫描时重试', error instanceof Error ? error.stack : undefined);
    } finally { this.running = false; }
  }

  private async execute(db: Prisma.TransactionClient, task: TaskDetails, now: Date) {
    const today = localDay(now);
    const scheduledAt = await this.skipPastDays(db, task, task.nextRunAt!, now);
    const update = (data: Prisma.ScheduledTaskUpdateInput) => db.scheduledTask.update({ where: { id: task.id }, data });
    if (scheduledAt > now || localDay(scheduledAt) < today) {
      await update({ nextRunAt: scheduledAt });
      return;
    }
    const run = this.runData(task, scheduledAt, now);
    const existing = await db.scheduledTaskRun.findUnique({ where: { taskId_localDate: { taskId: task.id, localDate: today } } });
    if (existing) {
      await update({ nextRunAt: subsequentOccurrence(task.time, scheduledAt) });
      return;
    }

    let label: string;
    try {
      await this.checkCreator(db, task);
      label = await this.resolveLabel(db, task.babyId, task);
    } catch (error) {
      if (!(error instanceof BusinessException)) throw error;
      const reason = error.message;
      await db.scheduledTaskRun.create({ data: { ...run, result: 'FAILED', reason } });
      await update({ nextRunAt: null, pauseReason: reason });
      return;
    }
    const common = { babyId: task.babyId, creatorId: task.creatorId, remark: task.remark ?? undefined };
    const time = scheduledAt.toISOString();
    const record = task.kind === 'SUPPLEMENT'
      ? await this.supplements.create({ ...common, name: label, amount: task.amount ?? undefined, unit: task.unit ?? undefined, takeTime: time }, db)
      : await this.feeding.create({ ...common, feedingType: 'COMPLEMENTARY_FOOD', foodIds: task.foodIds, feedingTime: time }, db);
    await db.scheduledTaskRun.create({ data: { ...run, snapshot: { ...run.snapshot, label }, result: 'SUCCEEDED', recordId: record.id } });
    await update({ nextRunAt: subsequentOccurrence(task.time, scheduledAt), label });
  }

  private async skipPastDays(db: Prisma.TransactionClient, task: TaskDetails, first: Date, now: Date) {
    const today = localDay(now);
    const skipped: Prisma.ScheduledTaskRunCreateManyInput[] = [];
    let cursor = first;
    while (localDay(cursor) < today && skipped.length < 366) {
      skipped.push({ ...this.runData(task, cursor, now), result: 'SKIPPED', reason: '错过执行时间，仅补记当天' });
      cursor = subsequentOccurrence(task.time, cursor);
    }
    if (skipped.length) await db.scheduledTaskRun.createMany({ data: skipped, skipDuplicates: true });
    return cursor;
  }

  private runData(task: TaskDetails, scheduledAt: Date, now: Date) {
    const snapshot: RunSnapshot = {
      kind: task.kind, label: task.label, amount: task.amount, unit: task.unit, remark: task.remark,
      time: task.time, creatorName: task.creator.name, creatorRole: task.creator.role, babyName: task.baby.name,
    };
    return { taskId: task.id, localDate: localDay(scheduledAt), scheduledAt, processedAt: now, snapshot };
  }

  private change(
    req: FamilyRequest, id: number,
    change: (db: Prisma.TransactionClient, task: TaskDetails) => Promise<Prisma.ScheduledTaskUpdateInput>,
  ) {
    return this.prisma.$transaction(async (db) => {
      await db.$queryRaw`SELECT id FROM scheduled_task WHERE id = ${id} AND baby_id = ${req.babyId} FOR UPDATE`;
      const task = await this.find(db, req.babyId, id);
      const member = await this.member(db, req.babyId, req.accountId, true);
      if (!member.isAdmin && task.creatorAccountId !== req.accountId) throw forbidden('仅创建人和宝宝管理员可以管理任务');
      const data = await change(db, task);
      if (task.nextRunAt && 'nextRunAt' in data && data.nextRunAt !== task.nextRunAt) {
        const now = new Date();
        let cursor = task.nextRunAt;
        while (localDay(cursor) < localDay(now)) cursor = await this.skipPastDays(db, task, cursor, now);
      }
      const edited = await db.scheduledTask.update({ where: { id }, data, include: taskDetails });
      return this.view(edited, req.accountId, member);
    });
  }

  private async find(db: Prisma.TransactionClient, babyId: string, id: number) {
    const task = await db.scheduledTask.findFirst({ where: { id, babyId }, include: taskDetails });
    if (!task) throw new BusinessException(ErrorCode.RECORD_NOT_FOUND, '定时任务不存在');
    return task;
  }

  private async member(db: Prisma.TransactionClient, babyId: string, accountId: number, lock = false) {
    const [member] = await db.$queryRaw<Member[]>`SELECT creator_id AS "creatorId", is_admin AS "isAdmin"
      FROM baby_member WHERE baby_id = ${babyId} AND account_id = ${accountId} AND status = 'APPROVED'
      ${lock ? Prisma.sql`FOR SHARE` : Prisma.empty}`;
    if (!member) throw forbidden('当前账号没有宝宝的访问权限');
    return member;
  }

  private async checkCreator(db: Prisma.TransactionClient, task: ScheduledTask) {
    const [member] = await db.$queryRaw<{ creatorId: number | null }[]>`SELECT creator_id AS "creatorId"
      FROM baby_member WHERE baby_id = ${task.babyId} AND account_id = ${task.creatorAccountId}
      AND status = 'APPROVED' FOR SHARE`;
    if (!member || member.creatorId !== task.creatorId) throw forbidden('任务创建人的记录身份已失效');
  }

  private async nextAvailable(db: Prisma.TransactionClient, id: number, time: string) {
    const next = nextOccurrence(time, new Date());
    const processed = await db.scheduledTaskRun.findUnique({ where: { taskId_localDate: { taskId: id, localDate: localDay(next) } } });
    return processed ? subsequentOccurrence(time, next) : next;
  }

  private content(dto: ScheduledTaskDto): TaskContent {
    const supplement = dto.kind === 'SUPPLEMENT';
    return {
      kind: dto.kind, supplementConfigId: supplement ? dto.supplementConfigId ?? null : null,
      foodIds: supplement ? [] : dto.foodIds ?? [], amount: supplement ? dto.amount?.trim() || null : null,
      unit: supplement ? dto.unit?.trim() || null : null, remark: dto.remark?.trim() || null,
    };
  }

  private async resolveLabel(db: Prisma.TransactionClient, babyId: string, content: TaskContent) {
    if (content.kind === 'SUPPLEMENT') {
      if (!content.supplementConfigId) throw invalid('请选择补剂');
      const [config] = await db.$queryRaw<{ name: string }[]>`SELECT name FROM supplement_config
        WHERE id = ${content.supplementConfigId} AND baby_id = ${babyId} AND is_active FOR SHARE`;
      if (!config) throw invalid('补剂不存在或已停用');
      return config.name;
    }
    if (!content.foodIds.length) throw invalid('请选择至少一种辅食');
    const foods = await db.$queryRaw<{ id: number; name: string }[]>`SELECT id, name FROM food
      WHERE baby_id = ${babyId} AND id IN (${Prisma.join(content.foodIds)}) AND is_active ORDER BY id FOR SHARE`;
    if (foods.length !== content.foodIds.length) throw invalid('辅食不存在或已停用');
    return foods.map((food) => food.name).join('、');
  }

  private view({ baby, creator, creatorAccountId, ...task }: TaskDetails, accountId: number, member: Member) {
    return { ...task, babyName: baby.name, creatorName: creator.name, creatorRole: creator.role,
      active: Boolean(task.nextRunAt), canManage: member.isAdmin || creatorAccountId === accountId };
  }
}

type RunSnapshot = {
  kind: ScheduledTask['kind']; label: string; amount: string | null; unit: string | null; remark: string | null;
  time: string; creatorName: string; creatorRole: UserRole; babyName: string;
};

function invalid(message: string) { return new BusinessException(ErrorCode.PARAM_INVALID, message); }
function forbidden(message: string) { return new BusinessException(ErrorCode.UNAUTHORIZED, message, HttpStatus.FORBIDDEN); }
