import { http } from '@/utils/request';
import type { PaginatedResult } from '@baby-record/shared';

export const taskKinds = { SUPPLEMENT: '添加补剂记录', COMPLEMENTARY_FOOD: '添加辅食记录' } as const;
export type TaskKind = keyof typeof taskKinds;

export interface ScheduledTask {
  id: number;
  kind: TaskKind;
  time: string;
  label: string;
  babyName: string;
  creatorName: string;
  active: boolean;
  canManage: boolean;
  pauseReason: string | null;
  supplementConfigId: number | null;
  foodIds: number[];
  amount: string | null;
  unit: string | null;
  remark: string | null;
}

export type TaskInput = { time: string; remark: string } & (
  { kind: 'SUPPLEMENT'; supplementConfigId: number; amount: string; unit: string }
  | { kind: 'COMPLEMENTARY_FOOD'; foodIds: number[] }
);
export interface TaskRun {
  localDate: string;
  processedAt: string;
  result: 'SUCCEEDED' | 'FAILED' | 'SKIPPED';
  reason: string | null;
  recordId: number | null;
  snapshot: Pick<ScheduledTask, 'kind' | 'time' | 'label' | 'amount' | 'unit' | 'remark' | 'babyName' | 'creatorName'>;
}

export const scheduledTasksApi = {
  list: () => http.get<ScheduledTask[]>('/scheduled-tasks'),
  save: (data: TaskInput, id?: number) => id
    ? http.patch<ScheduledTask>(`/scheduled-tasks/${id}`, data)
    : http.post<ScheduledTask>('/scheduled-tasks', data),
  setActive: (id: number, active: boolean) => http.patch<ScheduledTask>(`/scheduled-tasks/${id}/status`, { active }),
  runs: (id: number, page: number) => http.get<PaginatedResult<TaskRun>>(`/scheduled-tasks/${id}/runs`, { page }),
};
