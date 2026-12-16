import {
  ALLERGY_CONCLUSION_LABELS, ALLERGY_SYMPTOMS, DIAPER_TYPE_LABELS, FEEDING_TYPE_LABELS, OBSERVATION_STATE_LABELS,
  SLEEP_TYPE_LABELS, vaccinationDoseLabel, type VaccinationPlan, componentsForFeeding, exerciseDefaults, feedingTypeForComponents, scoreAllergyObservations,
  type FoodAllergyObservations, type FoodAllergySymptom, type ObservationState, type AllergyConclusion, type FeedingComponent,
  type DashboardData, type FoodVo, type TemperatureVo, type ExerciseConfigVo, type SupplementConfigVo, type SleepVo, type PaginatedResult,
} from '@baby-record/shared';
import { api, babyContext, explain, isCurrentBaby, report } from '../../lib/api';
import { confirm, dateString, dateTime, timeString } from '../../lib/format';
import { recordKinds, recordOptions } from '../../lib/timeline';

const other = [
  { kind: 'supplement', icon: '💊', label: '补剂' }, { kind: 'foodAllergy', icon: '🔎', label: '辅食排敏' },
  { kind: 'activity', event: '运动', icon: '🤸', label: '运动' }, { kind: 'activity', event: '洗澡', icon: '🛁', label: '洗澡' },
  { kind: 'activity', event: '其他', icon: '✨', label: '其他' }, { kind: 'growth', metric: 'height', icon: '📏', label: '身高' },
  { kind: 'growth', metric: 'weight', icon: '⚖️', label: '体重' },
];
const timePresets = [{ minutes: 0, label: '现在' }, { minutes: 5, label: '5 分钟前' },
  { minutes: 10, label: '10 分钟前' }, { minutes: 30, label: '30 分钟前' }];
const recordTitles: Record<string, string> = { feeding: '喂养记录', diaper: '纸尿裤记录', sleep: '睡眠记录', temperature: '记录体温' };
const icons: Record<string, string> = {
  BREAST_MILK: '🤱', FORMULA: '🍼', COMPLEMENTARY_FOOD: '🥣', PEE: '💧', POOP: '💩', BOTH: '💧💩', DAYTIME: '☀️', NIGHT: '🌙',
};
const milkOptions = Array.from({ length: 31 }, (_, index) => index * 10 + ' ml');
const temperatureDegrees = [36, 37, 38, 39, 40, 41];
const temperatureDecimals = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const timestamps: Record<string, string> = {
  feeding: 'feedingTime', temperature: 'measureTime', diaper: 'changeTime', sleep: 'startTime', supplement: 'takeTime',
  activity: 'eventTime', foodAllergy: 'exposureTime', growth: 'measureTime',
};
const blankObservations = () => Object.fromEntries(ALLERGY_SYMPTOMS.map((item) => [item.key, 'UNOBSERVED'])) as FoodAllergyObservations;
const labelOptions = (options: Record<string, string>) => Object.entries(options).map(([value, label]) => ({ value, label, icon: icons[value] ?? '' }));
function sleepTypeFor(value: Date) {
  const minutes = value.getHours() * 60 + value.getMinutes();
  return minutes >= 360 && minutes <= 1080 ? 'DAYTIME' : 'NIGHT';
}

type RecordValue = {
  babyId: string; endTime?: string; feedingType?: FeedingComponent | 'MIXED'; components?: FeedingComponent[];
  foods?: FoodVo[]; food?: FoodVo; foodId?: number; name?: string; exerciseTypes?: string[];
  observations?: FoodAllergyObservations; [key: string]: unknown;
};
type Option<T> = T & { selected: boolean };
type FoodChoice = FoodVo & { conclusion: AllergyConclusion | ''; conclusionLabel: string };
const selectedOptions = <T, K>(items: T[], selected: K[], key: (item: T) => K): Option<T>[] =>
  items.map((item) => ({ ...item, selected: selected.includes(key(item)) }));

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    entry: { type: String, value: 'feeding' },
    recordId: { type: Number, value: 0 },
    pendingId: { type: Number, value: 0 },
    planId: { type: Number, value: 0 },
    embedded: { type: Boolean, value: false },
  },
  lifetimes: { attached() { void this.initialize(); } },
  pageLifetimes: {
    show() { if (this.data.vaccineReturning) void this.loadVaccinations(true); },
  },
  data: {
    vaccinations: [] as VaccinationPlan[], vaccineIndex: -1, vaccineDose: 0, vaccineDoseLabel: '', vaccineReturning: false,
    kind: '', title: '', otherIndex: 0, babyId: '', parent: '', ready: false, busy: false, saved: false, error: '',
    date: dateString(), time: timeString(), today: dateString(), endDate: dateString(), endTime: timeString(),
    ongoing: null as SleepVo | null, sleepMode: 'quick', customOpen: false, presets: [{ minutes: 30, label: '30 分钟' }, { minutes: 60, label: '1 小时' }, { minutes: 90, label: '1.5 小时' }, { minutes: 120, label: '2 小时' }],
    timePresets, milkOptions, temperatureDegrees, temperatureDecimals,
    typeOptions: [] as ReturnType<typeof labelOptions>, type: '', isMilk: true, hasFood: false,
    feedingComponents: ['BREAST_MILK'] as FeedingComponent[], componentLabels: labelOptions(FEEDING_TYPE_LABELS).filter((item) => item.value !== 'MIXED'),
    amountMl: '120', durationMinutes: '', temperature: '36.5', degrees: 36, decimal: 5, remark: '', height: '', weight: '', headCircumference: '',
    originalFoodId: 0,
    foodIds: [] as number[], foods: [] as FoodChoice[], foodId: 0, allergyUnavailable: false,
    includeSupplements: false, supplementIds: [] as number[], supplements: [] as SupplementConfigVo[], name: '',
    amount: '', unit: '', eventType: '运动', metric: '',
    description: '', exercises: [] as ExerciseConfigVo[], exerciseTypes: [] as string[],
    observations: blankObservations(), symptoms: ALLERGY_SYMPTOMS,
    observationStates: labelOptions(OBSERVATION_STATE_LABELS), conclusionLabels: labelOptions(ALLERGY_CONCLUSION_LABELS),
    suggested: '', urgent: false, finalConclusion: '', other,
  },
  methods: {
  back() {
    if (this.data.busy) return;
    if (this.data.kind === 'sleep' && !this.data.recordId && this.data.sleepMode === 'custom') {
      this.setData({ sleepMode: 'quick' });
      return;
    }
    this.triggerEvent('back');
  },
  cancel() { if (!this.data.busy) this.triggerEvent('cancel'); },
  openCustomSleep() { this.setData({ customOpen: true }); },
  closeCustomSleep() { this.setData({ customOpen: false }); },
  customSleepClosed() { if (this.data.customOpen) this.setData({ customOpen: false }); },
  async initialize() {
    const { entry, embedded } = this.data;
    const parent = !embedded && entry === 'other' ? 'other' : '';
    const option = recordOptions.find((item) => item.type === entry);
    const kind = option?.kind ?? entry;
    this.setData({ parent, otherIndex: parent ? other.findIndex((item) => item.event === option?.event && item.kind === kind) : 0,
      eventType: option?.event ?? '运动', metric: option?.metric ?? '' });
    await this.loadKind(kind);
  },
  async chooseOther(event: WxEvent) {
    if (this.data.busy || (!this.data.ready && !this.data.error)) return;
    const otherIndex = Number(event.currentTarget.dataset.index);
    const option = other[otherIndex];
    this.setData({ otherIndex, eventType: option.event ?? '运动', metric: option.metric ?? '', remark: '', name: '', amount: '', unit: '',
      description: '', supplementIds: [], exerciseTypes: [], height: '', weight: '', headCircumference: '' });
    await this.loadKind(option.kind);
  },
  async loadKind(kind: string) {
    const definition = recordKinds.find((item) => item.kind === kind);
    if (!definition) return report(new Error('记录类型无效'));
    const id = this.data.recordId;
    const now = new Date();
    const start = new Date(now.getTime() - 3600_000);
    const usesFoods = kind === 'feeding' || kind === 'foodAllergy';
    this.setData({
      kind, ready: false, error: '', today: dateString(now), date: dateString(now), time: timeString(now),
      typeOptions: kind === 'sleep' ? labelOptions(SLEEP_TYPE_LABELS) : kind === 'diaper' ? labelOptions(DIAPER_TYPE_LABELS) : [],
      type: kind === 'sleep' ? sleepTypeFor(now) : kind === 'diaper' ? 'BOTH' : '',
      ...(kind === 'foodAllergy' && { foodId: 0, originalFoodId: 0,
        observations: blankObservations(), finalConclusion: '' }),
    });
    const option = recordOptions.find((item) => item.type === this.data.entry);
    const label = option?.event || option?.metric ? option.label : definition.label;
    this.setData({ title: this.data.parent ? '其他记录' : id ? '编辑' + definition.label : recordTitles[kind] ?? label + '记录' });
    if (kind === 'vaccination') return this.loadVaccinations();
    try {
      const baby = (await babyContext())?.baby;
      if (!baby) return;
      const [record, activeFoods, supplements, exercises, sleeps, latestTemperature, dashboard] = await Promise.all([
        id ? api<RecordValue>(definition.path + '/' + id) : Promise.resolve(null),
        usesFoods ? api<FoodVo[]>('/foods') : Promise.resolve([]),
        kind === 'feeding' || kind === 'supplement' ? api<SupplementConfigVo[]>('/supplement-configs') : Promise.resolve([]),
        kind === 'activity' && (id || this.data.eventType === '运动') ? api<ExerciseConfigVo[]>('/exercise-configs') : Promise.resolve([]),
        kind === 'sleep' && !id ? api<PaginatedResult<SleepVo>>('/sleeps', 'GET', { babyId: baby.id, ongoing: true, pageSize: 1 }) : Promise.resolve(null),
        kind === 'temperature' && !id ? api<TemperatureVo | null>('/temperatures/latest', 'GET', { babyId: baby.id }) : Promise.resolve(null),
        usesFoods ? api<Pick<DashboardData, 'foodAllergySummary'>>('/dashboard', 'GET', { babyId: baby.id }).catch(() => null) : Promise.resolve(null),
      ]);
      if (!isCurrentBaby(baby.id)) return;
      if (record && record.babyId !== baby.id) throw new Error('请切换到该记录所属的宝宝');
      const conclusions = new Map<number, AllergyConclusion>();
      if (dashboard?.foodAllergySummary) {
        const { allergic, possible, notAllergic } = dashboard.foodAllergySummary;
        for (const item of notAllergic) conclusions.set(item.foodId, 'NOT_ALLERGIC');
        for (const item of possible) conclusions.set(item.foodId, 'POSSIBLE');
        for (const item of allergic) conclusions.set(item.foodId, 'ALLERGIC');
      }
      const availableFoods = [...activeFoods];
      for (const food of record?.foods ?? (record?.food ? [record.food] : [])) {
        if (!availableFoods.some((item) => item.id === food.id)) availableFoods.push(food);
      }
      const foods: FoodChoice[] = availableFoods.map((food) => {
        const conclusion = conclusions.get(food.id) ?? '';
        return { ...food, conclusion, conclusionLabel: conclusion ? ALLERGY_CONCLUSION_LABELS[conclusion] : '' };
      });
      const existingExerciseTypes = record?.exerciseTypes ?? [];
      this.setData({
        babyId: baby.id, foods, allergyUnavailable: usesFoods && !dashboard?.foodAllergySummary,
        supplements,
        exercises: [...exercises, ...existingExerciseTypes.filter((name) => !exercises.some((item) => item.name === name))
          .map((name, index) => ({ id: -index - 1, name, emoji: null, isActive: false, updatedTime: '', createdTime: '',
            defaultAmount: String(record?.amount ?? ''), defaultUnit: (record?.unit ?? '分钟') as ExerciseConfigVo['defaultUnit'] }))],
        ongoing: sleeps?.list?.[0] ?? null,
        ongoingSince: sleeps?.list?.[0] ? timeString(sleeps.list[0].startTime) : '',
        height: '', weight: '', headCircumference: '',
        endDate: dateString(now), endTime: timeString(now),
      });
      if (kind === 'sleep' && !id) this.setData({ date: dateString(start), time: timeString(start) });
      if (record) this.fill(record);
      if (kind === 'temperature') this.setTemperature(String(record?.temperature ?? latestTemperature?.temperature ?? '36.5'));
      this.updateOptions();
      this.score();
      this.setData({ ready: true });
    } catch (error) { this.setData({ error: explain(error) }); }
  },
  retry() { if (this.data.kind === 'vaccination') void this.loadVaccinations(); else void this.loadKind(this.data.kind); },
  async loadVaccinations(returning = false) {
    this.setData({ ready: false, error: '', vaccineReturning: false, vaccineDose: 0, vaccineDoseLabel: '' });
    try {
      const baby = (await babyContext())?.baby;
      if (!baby) return;
      const plans = await api<VaccinationPlan[]>('/vaccinations', 'GET', undefined, baby.id);
      if (!isCurrentBaby(baby.id)) return;
      const { recordId, planId } = this.data;
      if (recordId) {
        const plan = plans.find((item) => item.doses.some((dose) => dose.id === recordId && dose.administeredAt));
        const dose = plan?.doses.find((item) => item.id === recordId);
        if (!plan || !dose?.administeredAt) throw new Error('该接种记录已移除');
        const actual = new Date(dose.administeredAt);
        this.setData({ babyId: baby.id, vaccinations: [plan], date: dateString(actual), time: timeString(actual),
          vaccineIndex: 0, vaccineDose: dose.id, vaccineDoseLabel: vaccinationDoseLabel(dose.number, dose.oral), ready: true });
        return;
      }
      if (this.data.pendingId) {
        const plan = plans.find((item) => item.id === planId);
        const dose = plan?.doses.find((item) => item.id === this.data.pendingId);
        if (!plan || !dose?.appointment || dose.administeredAt) throw new Error('预约状态已改变，请返回后重新选择');
        this.setData({ babyId: baby.id, vaccinations: [plan], vaccineIndex: 0, vaccineDose: dose.id,
          vaccineDoseLabel: vaccinationDoseLabel(dose.number, dose.oral), ready: true });
        return;
      }
      const vaccinations = plans.filter((plan) => plan.next);
      this.setData({ babyId: baby.id, vaccinations, vaccineIndex: -1, ready: true });
      const index = vaccinations.findIndex((plan) => plan.id === planId);
      if (index >= 0 || (returning && vaccinations.length === 1)) this.selectVaccine(Math.max(index, 0));
    } catch (error) { this.setData({ error: explain(error) }); }
  },
  chooseVaccine(event: WxInput) { this.selectVaccine(Number(event.detail.value)); },
  selectVaccine(index: number) {
    const plan = this.data.vaccinations[index];
    const next = plan?.next;
    if (!next) return;
    const dose = plan.doses[next.number - 1];
    this.setData({ vaccineIndex: index, vaccineDose: dose.id, vaccineDoseLabel: vaccinationDoseLabel(dose.number, dose.oral) });
  },
  goAddVaccine() {
    if (this.data.busy) return;
    this.setData({ vaccineReturning: true });
    this.triggerEvent('managevaccines', { active: true });
    wx.navigateTo({ url: '/pages/vaccinations/index?add=1', fail: () => {
      this.setData({ vaccineReturning: false });
      this.triggerEvent('managevaccines', { active: false });
    } });
  },
  fill(record: RecordValue) {
    const { kind } = this.data;
    const date = new Date(String(record[timestamps[kind]]));
    const editable = ['remark', 'amountMl', 'durationMinutes', 'temperature', 'height', 'weight', 'headCircumference', 'name',
      'amount', 'unit', 'eventType', 'description', 'finalConclusion'];
    const values = Object.fromEntries(editable.filter((key) => key in record).map((key) => [key, String(record[key] ?? '')]));
    // 喂养时长是喂养字段，睡眠时长由开始与结束时间计算。
    if (kind !== 'feeding') delete values.durationMinutes;
    const feedingComponents = componentsForFeeding({
      feedingType: record.feedingType ?? 'BREAST_MILK',
      components: record.components,
      foods: record.foods ?? [],
    });
    const end = record.endTime ? new Date(record.endTime) : null;
    this.setData({
      ...values, date: dateString(date), time: timeString(date),
      ...(kind === 'feeding' && { feedingComponents, foodIds: (record.foods ?? []).map((food) => food.id) }),
      ...(kind === 'diaper' && { type: String(record.type) }),
      ...(kind === 'sleep' && { type: String(record.sleepType), sleepMode: end ? 'custom' : 'ongoing',
        endDate: end ? dateString(end) : dateString(), endTime: end ? timeString(end) : timeString() }),
      ...(kind === 'activity' && { exerciseTypes: record.exerciseTypes ?? [] }),
      ...(kind === 'foodAllergy' && {
        foodId: record.foodId ?? 0, originalFoodId: record.foodId ?? 0,
        observations: record.observations ?? blankObservations(),
      }),
    });
  },
  updateOptions() {
    const { kind, feedingComponents, componentLabels, foods, foodIds, foodId, supplements, supplementIds, exercises, exerciseTypes } = this.data;
    this.setData({
      isMilk: feedingComponents.some((component) => component !== 'COMPLEMENTARY_FOOD'),
      hasFood: feedingComponents.includes('COMPLEMENTARY_FOOD'),
      componentChoices: selectedOptions(componentLabels, feedingComponents, (item) => item.value),
      foodChoices: selectedOptions(foods, kind === 'foodAllergy' ? [foodId] : foodIds, (item) => item.id),
      supplementChoices: selectedOptions(supplements, supplementIds, (item) => item.id),
      exerciseChoices: selectedOptions(exercises, exerciseTypes, (item) => item.name),
    });
  },
  field(event: WxInput) {
    const key = String(event.currentTarget.dataset.key);
    this.setData({ [key]: event.detail.value });
  },
  presetTime(event: WxEvent) {
    const value = new Date(Date.now() - Number(event.currentTarget.dataset.minutes) * 60_000);
    this.setData({ date: dateString(value), time: timeString(value) });
  },
  chooseMilk(event: WxInput) { this.setData({ amountMl: String(Number(event.detail.value) * 10) }); },
  setTemperature(value: string) {
    const [whole, fraction] = Number(value).toFixed(1).split('.');
    this.setData({ temperature: whole + '.' + fraction, degrees: Number(whole), decimal: Number(fraction) });
  },
  chooseTemperature(event: WxInput) {
    const [degrees, decimal = '0'] = this.data.temperature.split('.');
    const index = Number(event.detail.value);
    const value = event.currentTarget.dataset.part === 'degree'
      ? temperatureDegrees[index] + '.' + (temperatureDegrees[index] === 41 ? '0' : decimal)
      : degrees + '.' + index;
    this.setTemperature(value);
  },
  pickValue(event: WxEvent) {
    const { key, value } = event.currentTarget.dataset;
    this.setData({ [String(key)]: value });
  },
  toggleComponent(event: WxEvent) {
    const choice = event.currentTarget.dataset.value as FeedingComponent;
    const current = this.data.feedingComponents;
    const next = current.includes(choice) ? current.filter((item) => item !== choice) : [...current, choice];
    if (!next.length) return;
    this.setData({ feedingComponents: next });
    this.updateOptions();
  },
  toggleItem(event: WxEvent) {
    const { key, value } = event.currentTarget.dataset;
    if (key === 'exerciseTypes') {
      const choice = String(value);
      const current = this.data.exerciseTypes;
      const next = current.includes(choice) ? current.filter((item) => item !== choice) : [...current, choice];
      const items = next.map((name) => this.data.exercises.find((item) => item.name === name)).filter((item): item is ExerciseConfigVo => !!item);
      const preferred = exerciseDefaults(items);
      this.setData({ exerciseTypes: next, amount: preferred?.defaultAmount ?? '', unit: preferred?.defaultUnit ?? '' });
    } else if (key === 'supplementIds') {
      const id = Number(value);
      const current = this.data[key];
      this.setData({ [key]: current.includes(id) ? current.filter((item) => item !== id) : [...current, id] });
    }
    this.updateOptions();
  },
  chooseFood(event: WxEvent) {
    const id = Number(event.currentTarget.dataset.id);
    const { busy, kind, foods, foodIds } = this.data;
    if (busy || !foods.some((food) => food.id === id)) return;
    if (kind === 'foodAllergy') this.setData({ foodId: id });
    else this.setData({ foodIds: foodIds.includes(id) ? foodIds.filter((item) => item !== id) : [...foodIds, id] });
    this.updateOptions();
  },
  chooseSupplement(event: WxEvent) {
    const supplement = this.data.supplements[Number(event.currentTarget.dataset.index)];
    if (supplement) this.setData({ name: supplement.name, amount: supplement.defaultAmount ?? '', unit: supplement.defaultUnit ?? '' });
  },
  toggleSupplements() { this.setData({ includeSupplements: !this.data.includeSupplements }); },
  observe(event: WxEvent) {
    const { key, value } = event.currentTarget.dataset;
    this.setData({ observations: { ...this.data.observations, [key as FoodAllergySymptom]: value as ObservationState } });
    this.score();
  },
  score() {
    const score = scoreAllergyObservations(this.data.observations);
    this.setData({ suggested: ALLERGY_CONCLUSION_LABELS[score.conclusion], urgent: score.urgent });
  },
  async sleepAction(event: WxEvent) {
    const { babyId, type, ongoing, busy, ready } = this.data;
    if (busy || !ready || !isCurrentBaby(babyId)) return;
    const action = event.currentTarget.dataset.action;
    this.setData({ busy: true });
    try {
      if (action === 'start') await api('/sleeps/start', 'POST', { babyId, sleepType: type });
      else if (action === 'end' && ongoing) await api('/sleeps/' + ongoing.id + '/end', 'PATCH', {});
      else if (action === 'preset') {
        const minutes = Number(event.currentTarget.dataset.minutes);
        if (!await confirm('记录小睡', '保存刚结束的 ' + minutes + ' 分钟睡眠？')) return;
        const end = new Date();
        const start = new Date(end.getTime() - minutes * 60000);
        await api('/sleeps', 'POST', { babyId, sleepType: type, startTime: start.toISOString(), endTime: end.toISOString() });
      }
      this.finish('睡眠记录已保存');
    } catch (error) { report(error); }
    finally { if (!this.data.saved) this.setData({ busy: false }); }
  },
  async submit() {
    const d = this.data;
    if (d.busy || !d.ready || !isCurrentBaby(d.babyId)) return;
    const definition = recordKinds.find((item) => item.kind === d.kind);
    if (!definition) return;
    this.setData({ busy: true });
    try {
      const time = dateTime(d.date, d.time);
      if (d.kind === 'vaccination') {
        if (!d.vaccineDose) throw new Error('请先选择疫苗');
        await api('/vaccinations/doses/' + d.vaccineDose, d.recordId ? 'PATCH' : 'POST', { administeredAt: time }, d.babyId);
        this.finish('接种记录已保存');
        return;
      }
      const payload: Record<string, unknown> = { [timestamps[d.kind]]: time, remark: d.remark.trim(), ...(!d.recordId && { babyId: d.babyId }) };
      if (d.kind === 'feeding') {
        if (d.hasFood && !d.foodIds.length) throw new Error('请选择至少一种辅食');
        Object.assign(payload, {
          feedingType: feedingTypeForComponents(d.feedingComponents), components: d.feedingComponents,
          amountMl: d.isMilk && d.amountMl ? Number(d.amountMl) : null, foodIds: d.hasFood ? d.foodIds : [],
          ...(d.recordId && { durationMinutes: d.durationMinutes ? Number(d.durationMinutes) : null }),
        });
      } else if (d.kind === 'diaper') payload.type = d.type;
      else if (d.kind === 'temperature') payload.temperature = Number(d.temperature);
      else if (d.kind === 'sleep') {
        payload.sleepType = d.type;
        if (d.sleepMode === 'custom' || d.customOpen) payload.endTime = dateTime(d.endDate, d.endTime);
      } else if (d.kind === 'supplement') {
        if (!d.name) throw new Error('请先选择补剂');
        Object.assign(payload, { name: d.name, amount: d.amount.trim(), unit: d.unit.trim() });
      } else if (d.kind === 'activity') {
        payload.eventType = d.eventType;
        if (d.eventType === '运动') {
          if (!d.exerciseTypes.length || !d.amount || !d.unit) throw new Error('请选择运动并填写有效数量');
          Object.assign(payload, { exerciseTypes: d.exerciseTypes, amount: d.amount, unit: d.unit });
        } else {
          payload.description = d.description.trim();
        }
      } else if (d.kind === 'growth') {
        if (!d.height && !d.weight && !d.headCircumference) throw new Error('请填写至少一项成长数据');
        Object.assign(payload, Object.fromEntries((['height', 'weight', 'headCircumference'] as const).flatMap<[string, number | null]>((key) => {
          const value = d[key];
          return value ? [[key, Number(value)]] : d.recordId ? [[key, null]] : [];
        })));
      } else if (d.kind === 'foodAllergy') {
        if (!d.foodId || !d.finalConclusion) throw new Error('请选择辅食和最终结论');
        if (scoreAllergyObservations(d.observations).conclusion !== d.finalConclusion as AllergyConclusion &&
          !await confirm('结论与系统建议不同', '系统建议为“' + d.suggested + '”，仍按你的结论保存吗？')) return;
        Object.assign(payload, {
          observations: d.observations, finalConclusion: d.finalConclusion,
          ...((!d.recordId || d.foodId !== d.originalFoodId) && { foodId: d.foodId }),
        });
      }
      const path = definition.path + (d.recordId ? '/' + d.recordId : '');
      await api(path, d.recordId ? 'PATCH' : 'POST', payload);
      let message = '记录已保存';
      if (d.kind === 'feeding' && !d.recordId && d.includeSupplements) {
        const results = await Promise.allSettled(d.supplements.filter((item) => d.supplementIds.includes(item.id)).map((item) =>
          api('/supplements', 'POST', { babyId: d.babyId, takeTime: time, name: item.name, amount: item.defaultAmount, unit: item.defaultUnit })));
        const failed = results.filter((item) => item.status === 'rejected').length;
        if (failed) await confirm('喂养已保存', failed + ' 条补剂记录未保存，可在「其他」中补录。');
        else if (results.length) message = '喂养和补剂已保存';
      }
      this.finish(message);
    } catch (error) { report(error); }
    finally { if (!this.data.saved) this.setData({ busy: false }); }
  },
  finish(message: string) {
    this.setData({ saved: true });
    wx.showToast({ title: message, icon: 'success' });
    this.triggerEvent('saved');
  },
  },
});
