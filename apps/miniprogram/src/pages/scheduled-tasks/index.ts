import { api, babyContext, explain, isCurrentBaby } from '../../lib/api';
import { applyAppearance } from '../../lib/appearance';
import { ScheduledTask, taskKinds } from '../../lib/scheduled-tasks';

Page({
  data: { babyId: '', loading: true, error: '', tasks: [] as (ScheduledTask & { title: string })[] },
  onShow() { applyAppearance(this, 'detail'); void this.refresh(); },
  async onPullDownRefresh() { try { await this.refresh(); } finally { wx.stopPullDownRefresh(); } },
  back() { wx.navigateBack(); },
  async refresh() {
    this.setData({ loading: true, error: '' });
    try {
      const baby = (await babyContext())?.baby;
      if (!baby) return;
      const tasks = await api<ScheduledTask[]>('/scheduled-tasks', 'GET', undefined, baby.id);
      if (isCurrentBaby(baby.id)) this.setData({ babyId: baby.id, tasks: tasks.map((task) => ({ ...task, title: taskKinds[task.kind] })) });
    } catch (error) { this.setData({ tasks: [], error: explain(error) }); }
    finally { this.setData({ loading: false }); }
  },
  open(event: WxEvent) {
    const { babyId } = this.data;
    if (!babyId || !isCurrentBaby(babyId)) return;
    const id = Number(event.currentTarget.dataset.id);
    wx.navigateTo({ url: '/pages/scheduled-task/index?babyId=' + babyId + (id > 0 ? '&id=' + id : '') });
  },
});
