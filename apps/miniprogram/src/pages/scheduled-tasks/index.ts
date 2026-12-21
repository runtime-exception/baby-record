import { api, babyContext, explain, isCurrentBaby, isGuest, requireLogin } from '../../lib/api';
import { applyAppearance } from '../../lib/appearance';
import { ScheduledTask, taskKinds } from '../../lib/scheduled-tasks';

type TaskRow = ScheduledTask & { title: string; icon: string };

function filterTasks(tasks: TaskRow[], search: string, onlyActive: boolean) {
  const term = search.trim().toLowerCase();
  return tasks.filter((task) => (!onlyActive || task.active) &&
    [task.title, task.label, task.time, task.babyName, task.creatorName].some((value) => value.toLowerCase().includes(term)));
}

Page({
  data: {
    babyId: '', babyName: '', loading: true, error: '', search: '', onlyActive: false, guest: false,
    tasks: [] as TaskRow[], visibleTasks: [] as TaskRow[], formOpen: false, editingTask: null as ScheduledTask | null,
  },
  refreshRevision: 0,
  onShow() { applyAppearance(this, 'detail'); void this.refresh(); },
  onUnload() { this.refreshRevision++; },
  async onPullDownRefresh() { try { await this.refresh(); } finally { wx.stopPullDownRefresh(); } },
  back() { wx.navigateBack(); },
  async refresh() {
    const version = ++this.refreshRevision;
    const guest = isGuest();
    this.setData({ guest, loading: !guest });
    if (guest) {
      this.setData({ babyId: '', tasks: [], visibleTasks: [], error: '' });
      return;
    }
    this.setData({ loading: true, error: '' });
    try {
      const baby = (await babyContext())?.baby;
      if (!baby || version !== this.refreshRevision) return;
      const response = await api<ScheduledTask[]>('/scheduled-tasks', 'GET', undefined, baby.id);
      if (version !== this.refreshRevision || !isCurrentBaby(baby.id)) return;
      const tasks = response.map((task) => ({ ...task, title: taskKinds[task.kind], icon: task.kind === 'SUPPLEMENT' ? '💊' : '🥣' }));
      const { babyId, search, onlyActive, formOpen, editingTask } = this.data;
      this.setData({ babyId: baby.id, babyName: baby.nickname || baby.name, tasks,
        formOpen: babyId === baby.id && formOpen,
        editingTask: babyId === baby.id ? editingTask : null, visibleTasks: filterTasks(tasks, search, onlyActive) });
    } catch (error) {
      if (version === this.refreshRevision) this.setData({ tasks: [], visibleTasks: [], error: explain(error) });
    } finally {
      if (version === this.refreshRevision) this.setData({ loading: false });
    }
  },
  searchItems(event: WxInput) { this.setSearch(event.detail.value); },
  clearSearch() { this.setSearch(''); },
  setSearch(search: string) {
    this.setData({ search, visibleTasks: filterTasks(this.data.tasks, search, this.data.onlyActive) });
  },
  activeFilter(event: WxEvent<{ value: boolean }>) {
    const onlyActive = event.detail.value;
    this.setData({ onlyActive, visibleTasks: filterTasks(this.data.tasks, this.data.search, onlyActive) });
  },
  add() {
    const { babyId } = this.data;
    if (isGuest()) return void requireLogin('/pages/scheduled-tasks/index');
    if (babyId && isCurrentBaby(babyId)) this.setData({ formOpen: true, editingTask: null });
  },
  tapTask(event: WxEvent) {
    const id = Number(event.currentTarget.dataset.id);
    if (this.data.tasks.some((task) => task.id === id && task.canManage)) this.edit(event);
    else this.open(event);
  },
  edit(event: WxEvent) {
    if (!isCurrentBaby(this.data.babyId)) return;
    const id = Number(event.currentTarget.dataset.id);
    const task = this.data.tasks.find((item) => item.id === id && item.canManage);
    if (!task) return;
    this.setData({ formOpen: true, editingTask: task });
  },
  cancelEdit() { this.setData({ formOpen: false, editingTask: null }); },
  async saved() {
    this.cancelEdit();
    await this.refresh();
  },
  open(event: WxEvent) {
    const { babyId } = this.data;
    const id = Number(event.currentTarget.dataset.id);
    if (!babyId || !isCurrentBaby(babyId) || !id) return;
    wx.navigateTo({ url: '/pages/scheduled-task/index?babyId=' + babyId + '&id=' + id });
  },
});
