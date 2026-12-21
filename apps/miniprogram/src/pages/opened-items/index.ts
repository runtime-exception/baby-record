import { api, babyContext, explain, isCurrentBaby, isGuest, report, requireLogin, selectBaby } from '../../lib/api';
import { applyAppearance } from '../../lib/appearance';
import { confirm, dateString, dateTime, timeString } from '../../lib/format';

const units = ['hour', 'day', 'month'] as const;
const labels = ['小时', '天', '个月'];
interface Item {
  id: number; name: string; openedAt: string; expiresAt: string; shelfLife: number;
  unit: typeof units[number]; notification: string;
  remindAt?: string | null;
  customReminder?: boolean;
}
const states: Record<string, string> = {
  PENDING: '已订阅', RETRYING: '稍后自动重试', SENDING: '正在发送', SENT: '已发送提醒', FAILED: '提醒发送失败', UNKNOWN: '发送结果待确认',
};

const hour = 3600000;
const day = 24 * hour;
type Filter = 'active' | 'expired' | 'all';
const reminderChoices = [{ days: 3, label: '提前 3 天' }, { days: 1, label: '提前 1 天' }, { days: 0, label: '到期当天' }];

function reminderDate(expiresAt: string, days: number, time: string) {
  const date = new Date(expiresAt);
  date.setDate(date.getDate() - days);
  const [hours, minutes] = time.split(':').map(Number);
  date.setHours(hours, minutes, 0, 0);
  return date;
}

function reminderDraft(item: Item, days: number, time: string) {
  const date = reminderDate(item.expiresAt, days, time);
  return {
    reminderDays: days, reminderTime: time, reminderAt: date.toISOString(),
    reminderPreview: shortDate(date.toISOString()) + ' ' + timeString(date),
    reminderValid: +date > Date.now() && +date <= Date.parse(item.expiresAt),
  };
}

function expiryPreview(date: string, time: string, life: string, index: number) {
  const amount = Number(life);
  const unit = units[index];
  if (!date || !time || !/^[1-9]\d*$/.test(life) || amount > (unit === 'month' ? 1200 : 87660)) return '';
  const end = new Date(dateTime(date, time));
  if (unit === 'month') {
    const originalDay = end.getDate();
    end.setMonth(end.getMonth() + amount + 1, 0);
    end.setDate(Math.min(originalDay, end.getDate()));
  } else {
    end.setTime(end.getTime() + amount * (unit === 'day' ? day : hour));
  }
  return dateString(end) + ' ' + timeString(end);
}

function shortDate(value: string) {
  const date = new Date(value);
  const year = date.getFullYear() === new Date().getFullYear() ? '' : date.getFullYear() + '年';
  return year + (date.getMonth() + 1) + '月' + date.getDate() + '日';
}

function displayItem(item: Item) {
  const opened = Date.parse(item.openedAt);
  const end = Date.parse(item.expiresAt);
  const remaining = end - Date.now();
  const duration = Math.max(1, end - opened);
  const elapsed = Math.max(0, Math.min(duration, duration - remaining));
  const scale = item.unit === 'hour' ? hour : day;
  const label = scale === hour ? '小时' : '天';
  const left = remaining < hour ? Math.ceil(remaining / 60000) + ' 分钟'
    : remaining < day || scale === hour ? Math.ceil(remaining / hour) + ' 小时' : Math.ceil(remaining / day) + ' 天';
  const scheduled = item.notification === 'PENDING' || item.notification === 'RETRYING';
  return { ...item, overdue: remaining <= 0, remaining: remaining <= 0 ? '已到期' : '剩余 ' + left,
    opened: shortDate(item.openedAt), expires: shortDate(item.expiresAt) + ' ' + timeString(item.expiresAt),
    progress: Math.floor(elapsed / duration * 100),
    elapsed: '已过 ' + Math.floor(elapsed / scale) + ' ' + label + ' / 共 ' + Math.ceil(duration / scale) + ' ' + label,
    icon: /奶粉|配方奶|爱他美|德爱|飞鹤/.test(item.name) ? 'milk' : /滴剂|维生素|D3|AD/i.test(item.name) ? 'drops' : /米粉|辅食|果泥|益生菌/.test(item.name) ? 'food' : 'other',
    state: states[item.notification] || '',
    reminderLabel: item.notification === 'PENDING' && item.remindAt
      ? shortDate(item.remindAt) + ' ' + timeString(item.remindAt) : states[item.notification] || '设置提醒',
    supportsScheduling: item.remindAt !== undefined,
    canReschedule: remaining > 0 && scheduled,
    canSubscribe: remaining > 0 && ['NONE', 'FAILED', 'UNKNOWN'].includes(item.notification) };
}

type DisplayItem = ReturnType<typeof displayItem>;

function listView(items: DisplayItem[], search: string, filter: Filter) {
  const term = search.trim().toLowerCase();
  const matched = items.filter(item => item.name.toLowerCase().includes(term));
  const expired = matched.filter(item => item.overdue);
  const active = matched.filter(item => !item.overdue);
  return { filter, search, visibleItems: { active, expired, all: matched }[filter],
    tabs: [{ key: 'active', label: '使用中', count: active.length }, { key: 'expired', label: '已到期', count: expired.length },
      { key: 'all', label: '全部', count: matched.length }] };
}

Page({
  data: { babyId: '', target: '', babyName: '', templateId: '', items: [] as DisplayItem[],
    ...listView([], '', 'active'), preview: '',
    formOpen: false, editing: 0, name: '', date: '', time: '', today: '', life: '', unitIndex: 1, labels,
    reminder: null as DisplayItem | null, reminderDays: 3, reminderTime: '08:00', reminderAt: '', reminderPreview: '',
    reminderValid: false, reminderChoices, deadlineNote: false,
    busy: false, loading: true, error: '', guest: false },
  refreshRevision: 0,
  timer: undefined as number | undefined,
  onLoad(query: { babyId?: string; filter?: string }) {
    const filter = query.filter === 'all' ? 'all' : query.filter === 'expired' || query.babyId ? 'expired' : 'active';
    this.setData({ target: query.babyId || '', filter });
    this.resetEditor();
  },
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
    this.setData({ today: dateString(), items, ...listView(items, this.data.search, this.data.filter) });
    if (!this.data.busy && items.some((item) =>
      Date.parse(item.remindAt ?? item.expiresAt) <= Date.now() && ['PENDING', 'SENDING', 'RETRYING'].includes(item.notification))) {
      void this.refresh();
    }
  },
  async onPullDownRefresh() { try { await this.refresh(); } finally { wx.stopPullDownRefresh(); } },
  back() { wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/index' }) }); },
  async refresh() {
    const version = ++this.refreshRevision;
    const guest = isGuest();
    this.setData({ guest });
    if (guest) {
      this.setData({ loading: false, error: '', babyId: '', items: [], ...listView([], this.data.search, this.data.filter) });
      return;
    }
    try {
      const { target } = this.data;
      const context = await babyContext(true, undefined, target);
      if (!context || version !== this.refreshRevision) return;
      const baby = target ? context.list.find((b) => b.id === target) : context.baby;
      if (!baby) throw new Error('当前账号无法查看这个宝宝的物品');
      if (this.data.babyId && this.data.babyId !== baby.id) {
        this.resetEditor();
        this.setData({ reminder: null });
      }
      selectBaby(baby.id);
      const result = await api<{ items: Item[]; templateId: string | null }>('/opened-items', 'GET', undefined, baby.id);
      if (version !== this.refreshRevision) return;
      const items = result.items.map(displayItem);
      const previousReminder = this.data.reminder;
      const reminder = items.find(item => item.id === previousReminder?.id && item.expiresAt === previousReminder.expiresAt);
      this.setData({ babyId: baby.id, babyName: baby.nickname || baby.name, templateId: result.templateId || '',
        reminder: reminder && (reminder.canSubscribe || reminder.canReschedule) ? reminder : null,
        items, ...listView(items, this.data.search, this.data.filter),
        loading: false, today: dateString(), error: '' });
    } catch (error) {
      if (version === this.refreshRevision) this.setData({ loading: false, error: explain(error), items: [], visibleItems: [] });
    }
  },
  add() {
    const { babyId, busy } = this.data;
    if (isGuest()) return void requireLogin('/pages/opened-items/index');
    if (!busy && babyId && isCurrentBaby(babyId)) this.resetEditor(true);
  },
  editor(event: WxEvent) {
    if (this.data.busy || !isCurrentBaby(this.data.babyId)) return;
    const item = this.data.items.find((i) => i.id === Number(event.currentTarget.dataset.id));
    if (!item) return;
    const opened = new Date(item.openedAt);
    this.setData({ formOpen: true, editing: item.id, name: item.name, deadlineNote: Boolean(item.customReminder),
      preview: expiryPreview(dateString(opened), timeString(opened), String(item.shelfLife), units.indexOf(item.unit)),
      life: String(item.shelfLife), unitIndex: units.indexOf(item.unit),
      date: dateString(opened), time: timeString(opened) });
  },
  cancelEditor() { if (!this.data.busy) this.resetEditor(); },
  resetEditor(formOpen = false) {
    const now = new Date();
    this.setData({ formOpen, editing: 0, name: '', life: '', preview: '', unitIndex: 1, date: dateString(now), today: dateString(now), time: timeString(now) });
  },
  searchItems(event: WxInput) { this.setSearch(event.detail.value); },
  clearSearch() { this.setSearch(''); },
  setSearch(search: string) {
    this.setData(listView(this.data.items, search, this.data.filter));
  },
  chooseFilter(event: WxEvent) {
    const filter = this.data.tabs.find(tab => tab.key === event.currentTarget.dataset.key);
    if (filter) this.setData(listView(this.data.items, this.data.search, filter.key as Filter));
  },
  field(event: WxInput) {
    const key = String(event.currentTarget.dataset.key);
    const value = key === 'unitIndex' ? Number(event.detail.value) : event.detail.value;
    this.setData({ [key]: value });
    const { date, time, life, unitIndex } = this.data;
    this.setData({ preview: expiryPreview(date, time, life, unitIndex) });
  },
  async save() {
    const { formOpen, busy, babyId, editing, date, time, life, name, unitIndex } = this.data;
    if (!formOpen || busy || !babyId || !isCurrentBaby(babyId)) return;
    if (!name.trim()) return report(new Error('请输入物品名称'));
    if (!/^[1-9]\d*$/.test(life)) return report(new Error('请输入正整数保质期限'));
    if (!expiryPreview(date, time, life, unitIndex)) return report(new Error('开封后期限超过范围'));
    this.setData({ busy: true });
    try {
      const openedAt = dateTime(date, time);
      if (Date.parse(openedAt) > Date.now()) throw new Error('开封时间不能晚于现在');
      const saved = await api<Item>('/opened-items' + (editing ? '/' + editing : ''), editing ? 'PATCH' : 'POST',
        { name: name.trim(), openedAt, shelfLife: Number(life), unit: units[unitIndex] }, babyId);
      this.setData({ search: '', filter: Date.parse(saved.expiresAt) <= Date.now() ? 'expired' : 'active' });
      this.resetEditor();
      await this.refresh();
    } catch (error) { report(error); }
    finally { this.setData({ busy: false }); }
  },
  openReminder(event: WxEvent) {
    const item = this.data.items.find(row => row.id === Number(event.currentTarget.dataset.id));
    if (this.data.busy || !item || !isCurrentBaby(this.data.babyId) || !(item.canSubscribe || item.canReschedule)) return;
    if (!this.data.templateId || !item.supportsScheduling) return;
    const existing = item.canReschedule && item.remindAt ? item.remindAt : '';
    const time = existing ? timeString(existing) : '08:00';
    const drafts = reminderChoices.map(choice => reminderDraft(item, choice.days, time));
    const selection = drafts.find(draft => draft.reminderValid && +new Date(draft.reminderAt) === Math.floor(Date.parse(existing) / 60000) * 60000)
      ?? drafts.find(draft => draft.reminderValid);
    this.setData({ reminder: item, ...(selection ?? reminderDraft(item, 0, timeString(item.expiresAt))) });
  },
  closeReminder() { if (!this.data.busy) this.setData({ reminder: null }); },
  chooseReminderDay(event: WxEvent) {
    const days = Number(event.currentTarget.dataset.days);
    const { reminder, reminderTime, busy } = this.data;
    if (!busy && reminder && reminderChoices.some(choice => choice.days === days)) {
      this.setData(reminderDraft(reminder, days, reminderTime));
    }
  },
  changeReminderTime(event: WxInput) {
    const { reminder, reminderDays, busy } = this.data;
    if (!busy && reminder) this.setData(reminderDraft(reminder, reminderDays, event.detail.value));
  },
  async subscribe() {
    const { babyId, templateId, busy } = this.data;
    const item = this.data.reminder;
    if (busy || !babyId || !templateId || !item || !isCurrentBaby(babyId)) return;
    const { reminderAt, reminderValid } = reminderDraft(item, this.data.reminderDays, this.data.reminderTime);
    if (!reminderValid) {
      this.setData({ reminderValid: false });
      return report(new Error('请选择晚于当前时间且不晚于到期时间的提醒'));
    }
    this.setData({ busy: true });
    try {
      const path = '/opened-items/' + item.id + '/subscribe';
      if (!item.canReschedule) {
        if (!item.canSubscribe) return;
        if (!wx.requestSubscribeMessage) throw new Error('当前微信版本不支持订阅消息，请更新微信');
        const accepted = await new Promise<boolean>((resolve, reject) => wx.requestSubscribeMessage({
          tmplIds: [templateId], success: (result) => resolve(result[templateId] === 'accept'),
          fail: () => reject(new Error('无法打开微信订阅，请检查小程序的订阅消息设置')),
        }));
        if (!accepted) return report(new Error('未开启微信提醒，仍可在首页查看到期物品'));
      }
      if (!isCurrentBaby(babyId)) return;
      await api(path, item.canReschedule ? 'PATCH' : 'POST',
        item.canReschedule ? { remindAt: reminderAt } : { templateId, remindAt: reminderAt }, babyId);
      this.setData({ reminder: null });
      wx.showToast({ title: item.canReschedule ? '已更新提醒时间' : '已订阅一次提醒' });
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
      if (this.data.editing === item.id) this.resetEditor();
      await this.refresh();
    } catch (error) { report(error); }
    finally { this.setData({ busy: false }); }
  },
});
