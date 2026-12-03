import { api, babyContext, explain, isCurrentBaby, report, selectBaby } from '../../lib/api';
import { applyAppearance } from '../../lib/appearance';
import { confirm, dateString, dateTime, timeString } from '../../lib/format';

const units = ['hour', 'day', 'month'] as const;
const labels = ['小时', '天', '个月'];
interface Item {
  id: number; name: string; openedAt: string; expiresAt: string; shelfLife: number;
  unit: typeof units[number]; notification: string;
}
const states: Record<string, string> = {
  PENDING: '已订阅', RETRYING: '稍后自动重试', SENDING: '正在发送', SENT: '已发送提醒', FAILED: '提醒发送失败', UNKNOWN: '发送结果待确认',
};

function displayTime(value: string) { return dateString(new Date(value)) + ' ' + timeString(value); }
function displayItem(item: Item) {
  return { ...item, overdue: Date.parse(item.expiresAt) <= Date.now(),
    opened: displayTime(item.openedAt), expires: displayTime(item.expiresAt),
    duration: item.shelfLife + labels[units.indexOf(item.unit)], state: states[item.notification] || '',
    canSubscribe: ['NONE', 'FAILED', 'UNKNOWN'].includes(item.notification) };
}
Page({
  data: { babyId: '', target: '', babyName: '', templateId: '', items: [] as ReturnType<typeof displayItem>[],
    form: false, editing: 0, name: '', date: '', time: '', today: '', life: '', unitIndex: 1, labels,
    busy: false, loading: true, error: '' },
  refreshRevision: 0,
  timer: undefined as number | undefined,
  onLoad(query: { babyId?: string }) { this.setData({ target: query.babyId || '' }); },
  onShow() {
    applyAppearance(this, 'detail');
    if (!this.data.busy) void this.refresh();
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 60000);
  },
  onHide() { clearInterval(this.timer); this.refreshRevision++; },
  onUnload() { clearInterval(this.timer); this.refreshRevision++; },
  tick() {
    const items = this.data.items.map(displayItem);
    this.setData({ today: dateString(), items });
    if (!this.data.busy && items.some((item) => item.overdue && ['PENDING', 'SENDING', 'RETRYING'].includes(item.notification))) {
      void this.refresh();
    }
  },
  async onPullDownRefresh() { try { await this.refresh(); } finally { wx.stopPullDownRefresh(); } },
  back() { wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/index' }) }); },
  async refresh() {
    const version = ++this.refreshRevision;
    try {
      const { target } = this.data;
      const context = await babyContext(true, undefined, target);
      if (!context || version !== this.refreshRevision) return;
      const baby = target ? context.list.find((b) => b.id === target) : context.baby;
      if (!baby) throw new Error('当前账号无法查看这个宝宝的物品');
      if (this.data.babyId && this.data.babyId !== baby.id) this.close();
      selectBaby(baby.id);
      const result = await api<{ items: Item[]; templateId: string | null }>('/opened-items', 'GET', undefined, baby.id);
      if (version !== this.refreshRevision) return;
      this.setData({ babyId: baby.id, babyName: baby.nickname || baby.name, templateId: result.templateId || '',
        items: result.items.map(displayItem), loading: false, today: dateString(), error: '' });
    } catch (error) {
      if (version === this.refreshRevision) this.setData({ loading: false, error: explain(error), items: [] });
    }
  },
  editor(event: WxEvent) {
    if (this.data.busy) return;
    const item = this.data.items.find((i) => i.id === Number(event.currentTarget.dataset.id));
    const opened = item ? new Date(item.openedAt) : new Date();
    this.setData({ form: true, editing: item?.id || 0, name: item?.name || '',
      life: item ? String(item.shelfLife) : '', unitIndex: item ? units.indexOf(item.unit) : 1,
      date: dateString(opened), time: timeString(opened) });
    wx.pageScrollTo({ scrollTop: 0, duration: 180 });
  },
  close() { this.setData({ form: false }); },
  field(event: WxInput) { this.setData({ [String(event.currentTarget.dataset.key)]: event.detail.value }); },
  unit(event: WxInput) { this.setData({ unitIndex: Number(event.detail.value) }); },
  async save() {
    const { busy, babyId, editing, date, time, life, name, unitIndex } = this.data;
    if (busy || !babyId || !isCurrentBaby(babyId)) return;
    if (!name.trim()) return report(new Error('请输入物品名称'));
    if (!/^[1-9]\d*$/.test(life)) return report(new Error('请输入正整数保质期限'));
    this.setData({ busy: true });
    try {
      const openedAt = dateTime(date, time);
      if (Date.parse(openedAt) > Date.now()) throw new Error('开封时间不能晚于现在');
      await api('/opened-items' + (editing ? '/' + editing : ''), editing ? 'PATCH' : 'POST',
        { name: name.trim(), openedAt, shelfLife: Number(life), unit: units[unitIndex] }, babyId);
      this.close();
      await this.refresh();
    } catch (error) { report(error); }
    finally { this.setData({ busy: false }); }
  },
  async subscribe(event: WxEvent) {
    const { babyId, templateId, busy } = this.data;
    const id = Number(event.currentTarget.dataset.id);
    if (busy || !babyId || !templateId || !isCurrentBaby(babyId) || !this.data.items.some((i) => i.id === id && i.canSubscribe)) return;
    this.setData({ busy: true });
    try {
      if (!wx.requestSubscribeMessage) throw new Error('当前微信版本不支持订阅消息，请更新微信');
      const accepted = await new Promise<boolean>((resolve, reject) => wx.requestSubscribeMessage({
        tmplIds: [templateId], success: (result) => resolve(result[templateId] === 'accept'),
        fail: () => reject(new Error('无法打开微信订阅，请检查小程序的订阅消息设置')),
      }));
      if (!accepted) return report(new Error('未开启微信提醒，仍可在首页查看到期物品'));
      if (!isCurrentBaby(babyId)) return;
      await api('/opened-items/' + id + '/subscribe', 'POST', { templateId }, babyId);
      wx.showToast({ title: '已开启到期提醒' });
      await this.refresh();
    } catch (error) { report(error); }
    finally { this.setData({ busy: false }); }
  },
  async remove(event: WxEvent) {
    const { busy, babyId } = this.data;
    const item = this.data.items.find((i) => i.id === Number(event.currentTarget.dataset.id));
    if (busy || !babyId || !item || !isCurrentBaby(babyId)) return;
    this.setData({ busy: true });
    try {
      if (!await confirm('移除物品', '移除「' + item.name + '」并停止这件物品的到期提醒？') || !isCurrentBaby(babyId)) return;
      await api('/opened-items/' + item.id, 'DELETE', undefined, babyId);
      if (this.data.editing === item.id) this.close();
      await this.refresh();
    } catch (error) { report(error); }
    finally { this.setData({ busy: false }); }
  },
});
