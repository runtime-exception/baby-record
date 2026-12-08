import { PaginatedResult } from '@baby-record/shared';
import { api, babyContext, explain, isCurrentBaby, report } from '../../lib/api';
import { applyAppearance } from '../../lib/appearance';
import { dateString, timeString } from '../../lib/format';
import { openRecord } from '../../lib/timeline';
import { ScheduledTask, taskKinds } from '../../lib/scheduled-tasks';

interface Run {
  localDate: string;
  processedAt: string;
  result: 'SUCCEEDED' | 'FAILED' | 'SKIPPED';
  reason: string | null;
  recordId: number | null;
  snapshot: Pick<ScheduledTask, 'kind' | 'time' | 'label' | 'amount' | 'unit' | 'remark' | 'babyName' | 'creatorName'>;
}
const results = { SUCCEEDED: '执行成功', FAILED: '执行失败', SKIPPED: '已跳过' };
const runView = (run: Run) => ({ ...run, status: results[run.result], processed: dateString(new Date(run.processedAt)) + ' ' + timeString(run.processedAt) });

Page({
  data: {
    id: 0, babyId: '', babyName: '', task: null as ScheduledTask | null, heading: '任务详情',
    loading: true, busy: false, editing: false, error: '',
    kinds: taskKinds,
    runs: [] as ReturnType<typeof runView>[], page: 0, more: false, loadingRuns: false, runsError: '',
  },
  onLoad(query: { id?: string; babyId?: string }) {
    const id = Number(query.id || 0);
    this.setData({ id, babyId: query.babyId ?? '', heading: id ? '任务详情' : '新建任务' });
    void this.refresh();
  },
  onShow() { applyAppearance(this, 'detail'); },
  async onPullDownRefresh() { try { if (!this.data.editing) await this.refresh(); } finally { wx.stopPullDownRefresh(); } },
  back() { wx.navigateBack(); },
  async refresh() {
    this.setData({ loading: true, error: '' });
    try {
      const baby = (await babyContext())?.baby;
      if (!baby) return;
      if (this.data.babyId && String(baby.id) !== this.data.babyId) throw new Error('宝宝已切换，请返回任务列表');
      this.setData({ babyId: baby.id, babyName: baby.name });
      if (!this.data.id) {
        this.setData({ editing: true });
        return;
      }
      const task = await api<ScheduledTask>('/scheduled-tasks/' + this.data.id, 'GET', undefined, baby.id);
      this.setData({ task });
      await this.loadRuns(true);
    } catch (error) { this.setData({ error: explain(error) }); }
    finally { this.setData({ loading: false }); }
  },
  editor() {
    const { babyId, task, busy } = this.data;
    if (!busy && task?.canManage && isCurrentBaby(babyId)) this.setData({ editing: true, heading: '编辑任务' });
  },
  cancel() {
    if (!this.data.id) return this.back();
    this.setData({ editing: false, heading: '任务详情' });
  },
  async saved(event: WxEvent<ScheduledTask>) {
    const task = event.detail;
    this.setData({ id: task.id, task, editing: false, heading: '任务详情' });
    await this.loadRuns(true);
  },
  async toggleActive() {
    const { task, id, babyId, busy } = this.data;
    if (busy || !task?.canManage || !isCurrentBaby(babyId)) return;
    this.setData({ busy: true });
    try {
      const updated = await api<ScheduledTask>('/scheduled-tasks/' + id + '/status', 'PATCH', { active: !task.active }, babyId);
      this.setData({ task: updated });
    } catch (error) { report(error); }
    finally { this.setData({ busy: false }); }
  },
  moreRuns() { return this.loadRuns(); },
  async loadRuns(reset = false) {
    const d = this.data;
    if (d.loadingRuns || (!reset && !d.more && !d.runsError) || !isCurrentBaby(d.babyId)) return;
    if (reset) this.setData({ page: 0, runs: [], more: false });
    const page = reset ? 1 : d.page + 1;
    this.setData({ loadingRuns: true, runsError: '' });
    try {
      const result = await api<PaginatedResult<Run>>('/scheduled-tasks/' + d.id + '/runs', 'GET', { page }, d.babyId);
      const mapped = result.list.map(runView);
      const seen = new Set(this.data.runs.map((run) => run.localDate));
      this.setData({ runs: [...this.data.runs, ...mapped.filter((run) => !seen.has(run.localDate))], page,
        more: page * result.pageSize < result.total });
    } catch (error) { this.setData({ runsError: explain(error) }); }
    finally { this.setData({ loadingRuns: false }); }
  },
  viewRecord(event: WxEvent) {
    if (!isCurrentBaby(this.data.babyId)) return;
    const { id, kind } = event.currentTarget.dataset;
    if (id) openRecord(kind === 'SUPPLEMENT' ? 'supplement' : 'feeding', Number(id));
  },
});
