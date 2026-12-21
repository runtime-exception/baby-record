import {
  VACCINATION_INTERVAL_UNITS, VACCINATION_CHECKLIST, vaccinationDetail, vaccinationDoseLabel, vaccinationDeleteMessage, vaccinationPlanDraft, vaccinationPlanChanges, adjustVaccinationCount,
  type VaccinationInput, type VaccinationInterval, type VaccinationPlan, type VaccinationTemplate,
} from '@baby-record/shared';
import { api, babyContext, explain, isCurrentBaby, isGuest, report, requireLogin, selectBaby } from '../../lib/api';
import { applyAppearance, isDarkAppearance } from '../../lib/appearance';
import { dateTime, dateString, timeString } from '../../lib/format';

const units = ['day', 'week', 'month'] as const;
const labels = units.map((unit) => VACCINATION_INTERVAL_UNITS[unit]);

function displayPlan(plan: VaccinationPlan) {
  const detail = vaccinationDetail(plan);
  return {
    ...detail,
    progress: plan.completed + '/' + plan.doses.length,
    state: !plan.next ? '已完成' : plan.completed ? '接种中' : '未开始',
    tone: !plan.next ? 'complete' : plan.completed ? 'started' : '',
    doses: detail.doses.map((dose) => ({
      ...dose, title: vaccinationDoseLabel(dose.number, dose.oral),
      actual: dose.administeredAt ? dateString(new Date(dose.administeredAt)) + ' ' + timeString(dose.administeredAt) : '',
    })),
    next: plan.next && {
      ...plan.next, title: vaccinationDoseLabel(plan.next.number, plan.doses[plan.next.number - 1].oral),
    },
  };
}
type DisplayPlan = ReturnType<typeof displayPlan>;
type DraftInterval = { amount: string; unitIndex: number };

Page({
  data: {
    dark: false, id: 0, babyId: '', babyName: '', target: '', returnToRecord: false, plans: [] as DisplayPlan[],
    visiblePlans: [] as DisplayPlan[], selected: null as DisplayPlan | null, search: '',
    planDraft: null as ReturnType<typeof vaccinationPlanDraft> | null,
    editId: 0, editTitle: '', editTime: '', today: '',
    checklist: VACCINATION_CHECKLIST, appointmentId: 0, appointmentTitle: '', editor: '', templateKey: '', templates: [] as VaccinationTemplate[], visibleTemplates: [] as VaccinationTemplate[],
    templateSearch: '', name: '', count: '1', date: '', intervals: [] as DraftInterval[], labels,
    busy: false, loading: true, error: '', templateError: '', guest: false,
  },
  version: 0,
  requestedAppointment: 0,
  timer: undefined as number | undefined,
  onLoad(query: { babyId?: string; id?: string; add?: string; appointment?: string }) {
    this.requestedAppointment = Number(query.appointment) || 0;
    const id = Number(query.id) || 0;
    this.setData({ id, target: query.babyId ?? '', returnToRecord: query.add === '1' });
  },
  onShow() {
    applyAppearance(this, 'detail');
    this.setData({ dark: isDarkAppearance() });
    void this.refresh(true);
    this.timer = setInterval(() => { if (!this.data.busy && !this.data.editor) void this.refresh(); }, 60_000);
  },
  onHide() { this.version++; clearInterval(this.timer); },
  onUnload() { this.version++; clearInterval(this.timer); },
  async onPullDownRefresh() { try { await this.refresh(true); } finally { wx.stopPullDownRefresh(); } },
  back() {
    if (this.data.selected && !this.data.returnToRecord) return this.all();
    wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/index' }) }); },
  async refresh(showLoading = false) {
    if (this.data.busy) return;
    const request = ++this.version;
    const guest = isGuest();
    this.setData({ guest });
    if (guest) {
      this.setData({ babyId: '', plans: [], visiblePlans: [], selected: null, loading: false, error: '' });
      return;
    }
    if (showLoading && !this.data.babyId) this.setData({ loading: true, error: '' });
    try {
      const { target, id } = this.data;
      const deepLink = target ? { babyId: target, planId: id } : undefined;
      const context = await babyContext(true, undefined, undefined, deepLink);
      if (!context || request !== this.version) return;
      const baby = target ? context.list.find((item) => item.id === target) : context.baby;
      if (!baby) throw new Error('当前账号无法查看该宝宝的疫苗记录');
      if (this.data.babyId && this.data.babyId !== baby.id) this.setData({ id: 0, selected: null, editor: '' });
      selectBaby(baby.id);
      const items = await api<VaccinationPlan[]>('/vaccinations', 'GET', undefined, baby.id, undefined, deepLink);
      if (request !== this.version || !isCurrentBaby(baby.id)) return;
      this.setData({ babyId: baby.id, babyName: baby.nickname || baby.name, plans: items.map(displayPlan), error: '' });
      this.showPlans();
      if (this.requestedAppointment) {
        this.openAppointment(this.requestedAppointment);
        this.requestedAppointment = 0;
      }
      if (this.data.returnToRecord && !this.data.editor) void this.add();
    } catch (error) {
      if (request === this.version) this.setData({ error: explain(error) });
    } finally {
      if (request === this.version) this.setData({ loading: false });
    }
  },
  retry() { void this.refresh(true); },
  showPlans() {
    const { plans, search, id } = this.data;
    this.setData({
      visiblePlans: plans.filter((plan) => plan.name.includes(search.trim())),
      selected: plans.find((plan) => plan.id === id) ?? null,
    });
  },
  search(event: WxInput) { this.setData({ search: event.detail.value }); this.showPlans(); },
  detail(event: WxEvent) { this.setData({ id: Number(event.currentTarget.dataset.id) || 0 }); this.showPlans(); },
  all() { this.setData({ id: 0, target: ''}); this.showPlans(); },
  field(event: WxInput) { this.setData({ [String(event.currentTarget.dataset.key)]: event.detail.value }); },
  async add() {
    if (isGuest()) return void requireLogin('/pages/vaccinations/index');
    if (!isCurrentBaby(this.data.babyId) || this.data.busy) return;
    this.setData({ editor: 'add', templateKey: '', templateSearch: '', name: '', count: '1', date: '', intervals: [] });
    await this.loadTemplates();
  },
  async loadTemplates() {
    const scope = this.data.babyId;
    this.setData({ templateError: '' });
    try {
      const templates = await api<VaccinationTemplate[]>('/vaccinations/templates', 'GET', undefined, scope);
      if (isCurrentBaby(scope)) {
        this.setData({ templates });
        this.filterTemplates();
      }
    } catch (error) { if (isCurrentBaby(scope)) this.setData({ templateError: explain(error) }); }
  },
  filterTemplates() {
    this.setData({ visibleTemplates: this.data.templates.filter((item) => item.name.includes(this.data.templateSearch.trim())) });
  },
  searchTemplates(event: WxInput) { this.setData({ templateSearch: event.detail.value }); this.filterTemplates(); },
  chooseTemplate(event: WxEvent) { this.setData({ templateKey: String(event.currentTarget.dataset.key ?? '') }); },
  changeCount(event: WxInput) {
    const count = event.detail.value;
    const length = Math.min(19, Math.max(0, Math.floor(Number(count) || 0) - 1));
    const intervals = Array.from({ length }, (_, index) => this.data.intervals[index] ?? { amount: '', unitIndex: 0 });
    this.setData({ count, intervals });
  },
  intervalField(event: WxInput) {
    const index = Number(event.currentTarget.dataset.index);
    const key = event.currentTarget.dataset.key;
    const intervals = this.data.intervals.slice();
    intervals[index] = { ...intervals[index], [String(key)]: key === 'unitIndex' ? Number(event.detail.value) : event.detail.value };
    this.setData({ intervals });
  },
  appointment(event: WxEvent) { this.openAppointment(Number(event.currentTarget.dataset.id)); },
  openAppointment(id: number) {
    const dose = this.data.selected?.doses.find((item) => item.id === id);
    if (dose && !dose.administeredAt && !this.data.busy) this.setData({
      editor: 'appointment', appointmentId: dose.id, appointmentTitle: dose.title + '预约', date: dose.appointment || '',
    });
  },
  clearDate() { if (!this.data.busy) this.setData({ date: '' }); },
  cancel() {
    if (this.data.busy) return;
    this.setData({ editor: '' });
    if (this.data.returnToRecord) this.back();
  },
  async save() {
    const { editor, templateKey, name, count, date, intervals, selected, babyId } = this.data;
    if (this.data.busy || !isCurrentBaby(babyId) || !editor) return;
    if (editor === 'plan') {
      const draft = this.data.planDraft;
      if (!draft || selected?.id !== draft.id) return report(new Error('计划已变更，请刷新后重试'));
      const changes = vaccinationPlanChanges(draft);
      if (!changes.name) return report(new Error('请输入计划名称'));
      return this.mutate('/vaccinations/' + draft.id + '/plan', 'PATCH', changes);
    }
    if (editor === 'edit') {
      const dose = selected?.doses.find((item) => item.id === this.data.editId);
      if (!dose?.administeredAt) return report(new Error('接种记录已变更，请重新选择'));
      const administeredAt = dateTime(date, this.data.editTime);
      if (Date.parse(administeredAt) > Date.now()) return report(new Error('接种时间不能晚于现在'));
      if (dose.actual === date + ' ' + this.data.editTime) return this.cancel();
      return this.mutate('/vaccinations/doses/' + dose.id, 'PATCH', { administeredAt });
    }
    if (editor === 'appointment') {
      const dose = selected?.doses.find((item) => item.id === this.data.appointmentId);
      if (!dose || dose.administeredAt) return report(new Error('接种状态已改变，请重新选择针次'));
      return this.mutate('/vaccinations/doses/' + dose.id + '/appointment', 'PATCH', { date: date || null });
    }
    if (!templateKey) return report(new Error('请选择疫苗'));
    const doseCount = Number(count);
    if (templateKey === 'custom' && (!name.trim() || !Number.isInteger(doseCount) || doseCount < 1 || doseCount > 20)) {
      return report(new Error('请输入名称和 1–20 之间的总剂数'));
    }
    const input: VaccinationInput = templateKey === 'custom' ? {
      name: name.trim(), doseCount, firstDate: date || undefined,
      intervals: intervals.map(({ amount, unitIndex }): Partial<VaccinationInterval> =>
        amount ? { amount: Number(amount), unit: units[unitIndex] } : {}),
    } : { templateKey };
    this.setData({ busy: true });
    try {
      const plan = await api<{ id: number }>('/vaccinations', 'POST', input, babyId);
      if (!isCurrentBaby(babyId)) return;
      this.setData({ editor: '', id: plan.id });
      wx.showToast({ title: '疫苗已添加', icon: 'success' });
      if (this.data.returnToRecord) this.back();
    } catch (error) { report(error); }
    finally {
      this.setData({ busy: false });
      if (isCurrentBaby(babyId) && !this.data.returnToRecord) await this.refresh();
    }
  },
  async mutate(path: string, method: 'PATCH' | 'POST' | 'DELETE', data?: object) {
    const { babyId, busy } = this.data;
    if (busy || !isCurrentBaby(babyId)) return;
    this.setData({ busy: true });
    try {
      await api(path, method, data, babyId);
      this.setData({ editor: '' });
      wx.showToast({ title: '已更新', icon: 'success' });
    } catch (error) { report(error); }
    finally {
      this.setData({ busy: false });
      if (isCurrentBaby(babyId)) await this.refresh();
    }
  },
  managePlan() {
    if (!this.data.busy && this.data.selected) this.setData({ editor: 'actions' });
  },
  editPlan() {
    const { selected, busy } = this.data;
    if (busy || !selected) return;
    this.setData({ editor: 'plan', appointmentTitle: '编辑疫苗计划', planDraft: vaccinationPlanDraft(selected) });
  },
  adjustCount(event: WxEvent) {
    const { planDraft, busy } = this.data;
    if (busy || !planDraft) return;
    this.setData({ planDraft: adjustVaccinationCount(planDraft, Number(event.currentTarget.dataset.step)) });
  },
  clearPlanDate(event: WxEvent) {
    this.setData({ ['planDraft.appointments[' + Number(event.currentTarget.dataset.index) + '].date']: '' });
  },
  async deletePlan() {
    const { selected, babyId, busy } = this.data;
    if (!selected || busy || !isCurrentBaby(babyId)) return;
    this.setData({ editor: '' });
    const accepted = await new Promise<boolean>((resolve) => wx.showModal({
      title: '删除疫苗计划？', content: vaccinationDeleteMessage(selected),
      confirmText: '确认删除', confirmColor: '#e23c45',
      success: (result) => resolve(result.confirm), fail: () => resolve(false),
    }));
    if (!accepted || this.data.busy || this.data.selected?.id !== selected.id || !isCurrentBaby(babyId)) return;
    this.version++;
    this.setData({ busy: true });
    try {
      await api('/vaccinations/' + selected.id, 'DELETE', undefined, babyId);
      if (!isCurrentBaby(babyId)) return;
      this.setData({ plans: this.data.plans.filter((plan) => plan.id !== selected.id), search: '' });
      this.all();
      wx.showToast({ title: '已删除疫苗计划', icon: 'success' });
    } catch (error) { report(error); }
    finally {
      this.setData({ busy: false });
      if (isCurrentBaby(babyId)) await this.refresh();
    }
  },
  pause() {
    const selected = this.data.selected;
    if (selected) return this.mutate('/vaccinations/' + selected.id, 'PATCH', { paused: !selected.paused });
  },
  async undo() {
    const { selected, editId, editTitle, babyId, editor, busy } = this.data;
    if (busy || editor !== 'edit' || !selected || selected.lastRecorded !== editId) return;
    const accepted = await new Promise<boolean>((resolve) => wx.showModal({
      title: '撤销接种记录？',
      content: '撤销后，' + selected.name + ' ' + editTitle + ' 将恢复为未接种状态，接种进度及后续提醒将重新计算。',
      confirmText: '确认撤销', confirmColor: '#e23c45',
      success: (result) => resolve(result.confirm), fail: () => resolve(false),
    }));
    if (accepted && this.data.editor === 'edit' && this.data.editId === editId && isCurrentBaby(babyId)) {
      await this.mutate('/vaccinations/doses/' + editId, 'DELETE');
    }
  },
  record(event: WxEvent) {
    if (this.data.selected) wx.navigateTo({ url: '/pages/record/index?kind=vaccination&plan=' + this.data.selected.id
      + '&pending=' + Number(event.currentTarget.dataset.id) });
  },
  editRecord(event: WxEvent) {
    const dose = this.data.selected?.doses.find((item) => item.id === Number(event.currentTarget.dataset.id));
    if (!dose?.administeredAt || this.data.busy) return;
    const actual = new Date(dose.administeredAt);
    this.setData({ editor: 'edit', editTitle: dose.title, editId: dose.id,
      date: dateString(actual), editTime: timeString(actual), today: dateString() });
  },
  changeSetting(event: WxEvent<{ value: boolean | string }>) {
    const { selected, busy } = this.data;
    if (!selected?.remaining || busy) return;
    const key = String(event.currentTarget.dataset.key);
    const value = event.detail.value;
    if (key === 'enabled' && value && selected.options.some((option) => option.pending)
      && !selected.doses.some((dose) => dose.notifications?.some((note) => note.status === 'PAUSED'))) {
      return this.authorize(selected.options);
    }
    return this.mutate('/vaccinations/' + selected.id + '/reminders', 'PATCH', { [key]: value });
  },
  subscribe(event: WxEvent) {
    const { selected } = this.data;
    if (selected?.active) return this.authorize(selected.options.filter((item) => item.key === event.currentTarget.dataset.key));
  },
  async authorize(options: DisplayPlan['options']) {
    const { babyId, busy } = this.data;
    if (busy || !isCurrentBaby(babyId)) return;
    const ids: string[] = [];
    const grants = options.flatMap(({ pending }) => {
      if (!pending?.templateId || !pending.targetDate || ids.includes(pending.templateId)) return [];
      ids.push(pending.templateId);
      return [{ ...pending, templateId: pending.templateId }];
    });
    if (!ids.length) return;
    this.setData({ busy: true });
    try {
      const result = await new Promise<Record<string, string>>((resolve, reject) => {
        if (!wx.requestSubscribeMessage) return reject(new Error('请更新微信以授权订阅'));
        wx.requestSubscribeMessage({
          tmplIds: ids, success: resolve,
          fail: () => reject(new Error('微信订阅未开启，请检查小程序通知设置')),
        });
      });
      const accepted = grants.filter((grant) => result[grant.templateId] === 'accept');
      for (const { doseId, daysBefore, templateId, targetDate } of accepted) {
        if (!isCurrentBaby(babyId)) return;
        await api('/vaccinations/doses/' + doseId + '/subscribe', 'POST', { daysBefore, templateId, targetDate }, babyId);
      }
      if (!accepted.length) return report(new Error('未授权微信消息，仍可在首页查看提醒'));
      wx.showToast({ title: accepted.length === grants.length ? '已授权提醒' : '部分提醒已授权', icon: 'none' });
    } catch (error) { report(error); }
    finally {
      this.setData({ busy: false });
      if (isCurrentBaby(babyId)) await this.refresh();
    }
  },
});
