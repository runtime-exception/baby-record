import { PaginatedResult } from '@baby-record/shared';
import { api, babyContext, explain, isCurrentBaby, report } from '../../lib/api';
import { applyAppearance } from '../../lib/appearance';
import { dateString, timeString } from '../../lib/format';
import { openRecord } from '../../lib/timeline';
import { ScheduledTask, TaskKind, taskKinds } from '../../lib/scheduled-tasks';

interface Choice { id: number; name: string; defaultAmount?: string; defaultUnit?: string }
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
    id: 0, babyId: '', babyName: '', creatorName: '', task: null as ScheduledTask | null, heading: '任务详情',
    loading: true, busy: false, editing: false, error: '',
    kind: 'SUPPLEMENT' as TaskKind, kinds: taskKinds, time: '12:00', amount: '', unit: '', remark: '',
    supplementIndex: 0, supplements: [] as Choice[], foods: [] as (Choice & { selected: boolean })[],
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
        await this.editor();
        return;
      }
      const task = await api<ScheduledTask>('/scheduled-tasks/' + this.data.id, 'GET', undefined, baby.id);
      this.setData({ task, creatorName: task.creatorName });
      await this.loadRuns(true);
    } catch (error) { this.setData({ error: explain(error) }); }
    finally { this.setData({ loading: false }); }
  },
  async editor() {
    const { babyId, task, busy } = this.data;
    if (busy || !isCurrentBaby(babyId) || (task && !task.canManage)) return;
    this.setData({ busy: true });
    try {
      const [supplements, foods] = await Promise.all([
        api<Choice[]>('/supplement-configs', 'GET', undefined, babyId),
        api<Choice[]>('/foods', 'GET', undefined, babyId),
      ]);
      const activeFoodIds = new Set(foods.map((food) => food.id));
      const missingFoods = task?.foodIds.some((id) => !activeFoodIds.has(id));
      const options = [{ id: 0, name: '请选择补剂' }, ...supplements];
      const supplementIndex = Math.max(0, options.findIndex((item) => item.id === task?.supplementConfigId));
      this.setData({ editing: true, heading: task ? '编辑任务' : '新建任务', supplements: options, supplementIndex,
        foods: foods.map((food) => ({ ...food, selected: !missingFoods && Boolean(task?.foodIds.includes(food.id)) })),
        kind: task?.kind ?? 'SUPPLEMENT', time: task?.time ?? '12:00', amount: task?.amount ?? '',
        unit: task?.unit ?? '', remark: task?.remark ?? '',
      });
    } catch (error) {
      if (task) report(error);
      else this.setData({ error: explain(error) });
    } finally { this.setData({ busy: false }); }
  },
  cancel() {
    if (!this.data.id) return this.back();
    this.setData({ editing: false, heading: '任务详情' });
  },
  chooseKind(event: WxEvent) { this.setData({ kind: event.currentTarget.dataset.kind as TaskKind }); },
  field(event: WxInput) { this.setData({ [String(event.currentTarget.dataset.key)]: event.detail.value }); },
  chooseSupplement(event: WxInput) {
    const index = Number(event.detail.value);
    const selected = this.data.supplements[index];
    if (selected) this.setData({ supplementIndex: index, amount: selected.defaultAmount ?? '', unit: selected.defaultUnit ?? '' });
  },
  toggleFood(event: WxEvent) {
    const id = Number(event.currentTarget.dataset.id);
    this.setData({ foods: this.data.foods.map((item) => item.id === id ? { ...item, selected: !item.selected } : item) });
  },
  async save() {
    const d = this.data;
    if (d.busy || !isCurrentBaby(d.babyId)) return;
    const common = { kind: d.kind, time: d.time, remark: d.remark.trim() };
    const supplement = d.supplements[d.supplementIndex];
    const foodIds = d.foods.filter((item) => item.selected).map((item) => item.id);
    if (d.kind === 'SUPPLEMENT' ? !supplement?.id : !foodIds.length) {
      return report(new Error(d.kind === 'SUPPLEMENT' ? '请选择补剂' : '请选择至少一种辅食'));
    }
    const payload = d.kind === 'SUPPLEMENT'
      ? { ...common, supplementConfigId: supplement.id, amount: d.amount.trim(), unit: d.unit.trim() }
      : { ...common, foodIds };
    this.setData({ busy: true });
    try {
      const task = await api<ScheduledTask>('/scheduled-tasks' + (d.id ? '/' + d.id : ''), d.id ? 'PATCH' : 'POST', payload, d.babyId);
      this.setData({ id: task.id, task, creatorName: task.creatorName, editing: false, heading: '任务详情' });
      await this.loadRuns(true);
    } catch (error) { report(error); }
    finally { this.setData({ busy: false }); }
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
