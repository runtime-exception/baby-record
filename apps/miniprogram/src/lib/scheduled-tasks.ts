export type TaskKind = 'SUPPLEMENT' | 'COMPLEMENTARY_FOOD';

export interface ScheduledTask {
  id: number;
  kind: TaskKind;
  time: string;
  label: string;
  babyName: string;
  creatorName: string;
  active: boolean;
  canManage: boolean;
  nextRunAt: string | null;
  pauseReason: string | null;
  supplementConfigId: number | null;
  foodIds: number[];
  amount: string | null;
  unit: string | null;
  remark: string | null;
}

export const taskKinds: Record<TaskKind, string> = { SUPPLEMENT: '添加补剂记录', COMPLEMENTARY_FOOD: '添加辅食记录' };
