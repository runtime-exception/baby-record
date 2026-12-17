/**
 * 前后端共享类型定义
 * 与后端 Prisma schema / DTO / VO 保持一致
 */

// ============ 枚举 ============
export type Gender = 'MALE' | 'FEMALE';
export type UserRole = 'DAD' | 'MOM' | 'GRANDPA_P' | 'GRANDMA_P' | 'GRANDMA_M' | 'GRANDPA_M';
export type FeedingType = 'BREAST_MILK' | 'FORMULA' | 'COMPLEMENTARY_FOOD' | 'MIXED';
export type FeedingComponent = Exclude<FeedingType, 'MIXED'>;
export type DiaperType = 'PEE' | 'POOP' | 'BOTH';
export type SleepType = 'DAYTIME' | 'NIGHT';
export type AllergyConclusion = 'NOT_ALLERGIC' | 'POSSIBLE' | 'ALLERGIC';
export type ObservationState = 'YES' | 'NO' | 'UNOBSERVED';
export type FoodAllergySymptom =
  | 'hives'
  | 'facialSwelling'
  | 'immediateVomiting'
  | 'persistentCough'
  | 'breathingAbnormal'
  | 'repetitiveVomiting'
  | 'pallor'
  | 'lethargy'
  | 'eczemaWorsened'
  | 'delayedVomiting'
  | 'diarrhea';

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  DAD: '爸爸',
  MOM: '妈妈',
  GRANDPA_P: '爷爷',
  GRANDMA_P: '奶奶',
  GRANDMA_M: '姥姥',
  GRANDPA_M: '姥爷',
};

export const FEEDING_TYPE_LABELS: Record<FeedingType, string> = {
  BREAST_MILK: '母乳',
  FORMULA: '奶粉',
  COMPLEMENTARY_FOOD: '辅食',
  MIXED: '混合',
};

export const ALLERGY_CONCLUSION_LABELS: Record<AllergyConclusion, string> = {
  NOT_ALLERGIC: '不过敏',
  POSSIBLE: '可能过敏',
  ALLERGIC: '过敏',
};

export const OBSERVATION_STATE_LABELS: Record<ObservationState, string> = {
  YES: '是',
  NO: '否',
  UNOBSERVED: '未观察',
};

export const ALLERGY_SYMPTOMS: {
  key: FoodAllergySymptom;
  label: string;
  window: '几分钟～2 小时' | '约 1～4 小时' | '数小时～3 天';
  score: number;
}[] = [
  { key: 'hives', label: '荨麻疹', window: '几分钟～2 小时', score: 4 },
  { key: 'facialSwelling', label: '嘴唇、眼睑或面部肿胀', window: '几分钟～2 小时', score: 8 },
  { key: 'immediateVomiting', label: '呕吐', window: '几分钟～2 小时', score: 4 },
  { key: 'persistentCough', label: '突然持续咳嗽', window: '几分钟～2 小时', score: 8 },
  { key: 'breathingAbnormal', label: '喘鸣或呼吸异常', window: '几分钟～2 小时', score: 10 },
  { key: 'repetitiveVomiting', label: '反复、大量呕吐', window: '约 1～4 小时', score: 6 },
  { key: 'pallor', label: '脸色苍白', window: '约 1～4 小时', score: 3 },
  { key: 'lethargy', label: '异常嗜睡或精神明显变差', window: '约 1～4 小时', score: 3 },
  { key: 'eczemaWorsened', label: '湿疹明显加重', window: '数小时～3 天', score: 1 },
  { key: 'delayedVomiting', label: '反复呕吐', window: '数小时～3 天', score: 2 },
  { key: 'diarrhea', label: '腹泻', window: '数小时～3 天', score: 1 },
];

export type FoodAllergyObservations = Record<FoodAllergySymptom, ObservationState>;

export interface AllergyScoreResult {
  score: number;
  conclusion: AllergyConclusion;
  urgent: boolean;
}

/** 产品风险提示规则，不是临床诊断量表。 */
export function scoreAllergyObservations(observations: FoodAllergyObservations): AllergyScoreResult {
  const score = ALLERGY_SYMPTOMS.reduce(
    (total, symptom) => total + (observations[symptom.key] === 'YES' ? symptom.score : 0),
    0,
  );
  const hasYes = ALLERGY_SYMPTOMS.some((symptom) => observations[symptom.key] === 'YES');
  const hasUnobserved = ALLERGY_SYMPTOMS.some((symptom) => observations[symptom.key] === 'UNOBSERVED');
  const fpiesRedFlag =
    observations.repetitiveVomiting === 'YES' &&
    (observations.pallor === 'YES' || observations.lethargy === 'YES');
  const urgent =
    observations.facialSwelling === 'YES' ||
    observations.persistentCough === 'YES' ||
    observations.breathingAbnormal === 'YES' ||
    fpiesRedFlag;
  const conclusion: AllergyConclusion =
    score >= 8 ? 'ALLERGIC' : hasYes || hasUnobserved ? 'POSSIBLE' : 'NOT_ALLERGIC';
  return { score, conclusion, urgent };
}

export const DIAPER_TYPE_LABELS: Record<DiaperType, string> = {
  PEE: '尿',
  POOP: '便便',
  BOTH: '尿+便',
};

export const SLEEP_TYPE_LABELS: Record<SleepType, string> = {
  DAYTIME: '白天',
  NIGHT: '夜间',
};

export const GENDER_LABELS: Record<Gender, string> = {
  MALE: '男',
  FEMALE: '女',
};

export const ALL_USER_ROLES: UserRole[] = ['DAD', 'MOM', 'GRANDPA_P', 'GRANDMA_P', 'GRANDMA_M', 'GRANDPA_M'];
export const ALL_FEEDING_TYPES: FeedingType[] = ['BREAST_MILK', 'FORMULA', 'COMPLEMENTARY_FOOD', 'MIXED'];
export const ALL_DIAPER_TYPES: DiaperType[] = ['PEE', 'POOP', 'BOTH'];

// ============ 年龄 ============
export interface AgeInfo {
  years: number;
  months: number;
  days: number;
  totalDays: number;
  totalMonths: number;
  ageText: string;
  monthAgeText: string;
}

// ============ 实体 VO ============
/** 宝宝对外 ID：16 位小写十六进制随机码 */
export type BabyId = string;

export interface BabyVo {
  id: BabyId;
  name: string;
  nickname: string | null;
  gender: Gender;
  birthday: string;
  birthWeight: number | null;
  birthHeight: number | null;
  headCircumference: number | null;
  birthHospital: string | null;
  remark: string | null;
  avatar: string | null;
  createdTime: string;
  updatedTime: string;
  age: AgeInfo;
}

export interface UserVo {
  id: number;
  name: string;
  role: UserRole;
  createdTime: string;
}

/** 聚合记录中携带的创建用户概要。 */
export interface RecordCreator {
  id: number;
  name: string;
  role: UserRole;
}

export interface FeedingVo {
  id: number;
  babyId: BabyId;
  feedingTime: string;
  feedingType: FeedingType;
  components: FeedingComponent[];
  amountMl: number | null;
  durationMinutes: number | null;
  remark: string | null;
  creatorId: number;
  creator?: RecordCreator;
  createdTime: string;
  updatedTime?: string;
  foods: FoodVo[];
}

export interface FoodVo {
  id: number;
  name: string;
  emoji: string | null;
  isActive: boolean;
  createdTime: string;
  updatedTime: string;
}

export interface SupplementConfigVo {
  id: number;
  name: string;
  emoji: string | null;
  defaultAmount: string | null;
  defaultUnit: string | null;
  isActive: boolean;
  createdTime: string;
  updatedTime: string;
}

export interface ExerciseConfigVo {
  id: number;
  name: string;
  emoji: string | null;
  defaultAmount: string;
  defaultUnit: ExerciseUnit;
  isActive: boolean;
  createdTime: string;
  updatedTime: string;
}

export const EXERCISE_UNITS = ['分钟', '秒', '次'] as const;
export type ExerciseUnit = typeof EXERCISE_UNITS[number];

/** 输入顺序为选择顺序；时间单位优先，否则采用首项。 */
export function exerciseDefaults<T extends { defaultAmount: string; defaultUnit: ExerciseUnit }>(items: T[]) {
  return items.find((item) => item.defaultUnit !== '次') ?? items[0] ?? null;
}

export interface FoodAllergyRecordVo {
  id: number;
  babyId: BabyId;
  foodId: number;
  food: FoodVo;
  exposureTime: string;
  observations: FoodAllergyObservations;
  systemScore: number;
  systemConclusion: AllergyConclusion;
  finalConclusion: AllergyConclusion;
  urgent: boolean;
  positiveSymptoms: string[];
  remark: string | null;
  creatorId: number;
  creator?: RecordCreator;
  createdTime: string;
  updatedTime?: string;
}

export interface DiaperVo {
  id: number;
  babyId: BabyId;
  changeTime: string;
  type: DiaperType;
  remark: string | null;
  creatorId: number;
  creator?: RecordCreator;
  createdTime: string;
  updatedTime?: string;
}

export interface SleepVo {
  id: number;
  babyId: BabyId;
  startTime: string;
  endTime: string | null;
  durationMinutes: number | null;
  sleepType: SleepType;
  ongoing: boolean;
  remark: string | null;
  creatorId: number;
  creator?: RecordCreator;
  createdTime: string;
  updatedTime?: string;
}

export interface SupplementVo {
  id: number;
  babyId: BabyId;
  name: string;
  amount: string | null;
  unit: string | null;
  takeTime: string;
  remark: string | null;
  creatorId: number;
  creator?: RecordCreator;
  createdTime: string;
  updatedTime?: string;
}

export interface ActivityVo {
  exerciseTypes: string[];
  amount: string | null;
  unit: ExerciseUnit | null;
  id: number;
  babyId: BabyId;
  eventType: string;
  eventTime: string;
  description: string | null;
  remark: string | null;
  creatorId: number;
  creator?: RecordCreator;
  createdTime: string;
  updatedTime?: string;
}

// ============ API 通用 ============
export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
  details?: unknown;
  timestamp?: string;
  path?: string;
}

export interface PaginatedResult<T> {
  list: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ============ Dashboard ============
export interface StatusCard {
  lastTime: string | null;
  minutesSince: number | null;
  text: string | null;
}

export interface DashboardData {
  expiredItemCount?: number;
  vaccinationReminders?: VaccinationReminder[];
  feeding: StatusCard;
  diaper: StatusCard;
  sleep: StatusCard;
  wakePrediction: WakePrediction;
  feedingSuggestion: FeedingSuggestion | null;
  latestTemperature: Pick<TemperatureVo, 'temperature' | 'measureTime'> | null;
  /** 最新一次身高/体重测量（首页月龄旁展示） */
  latestGrowth: LatestGrowth | null;
  foodAllergySummary: FoodAllergySummary;
}

export interface FoodAllergySummaryItem {
  foodId: number;
  foodName: string;
  conclusion: AllergyConclusion;
  symptoms: string[];
  exposureTime: string;
}

export interface FoodAllergySummary {
  allergic: FoodAllergySummaryItem[];
  possible: FoodAllergySummaryItem[];
  notAllergic: FoodAllergySummaryItem[];
}

export interface WakePrediction {
  isSleeping: boolean;
  lastWakeTime: string | null;
  sleepWindowStart: string | null;
  recommendedSleepTime: string | null;
  maxAwakeUntil: string | null;
  recommendedWakeMinutes: number;
  maxWakeMinutes: number;
  ageMonths: number;
  sourceUrl: string;
}

/** 首页喂养建议：基于最近一次喂养时间与宝宝月龄推算 */
export interface FeedingSuggestion {
  lastFeedTime: string;
  recommendedNextFeedTime: string;
  recommendedIntervalMinutes: number;
  intervalRangeText: string;
  perFeedMinMl: number | null;
  perFeedMaxMl: number | null;
  dailyAmountMl: number | null;
  feedingCount: number;
  lastFeedingType: FeedingType;
  lastAmountMl: number | null;
  ageMonths: number;
  sourceUrl: string;
}

// ============ 时间间隔分析 ============
export interface IntervalResult {
  latest: { id: number; time: string } | null;
  previous: { id: number; time: string } | null;
  intervalMinutes: number | null;
  intervalText: string | null;
}

// ============ 统计 ============
export type RangeType = 'today' | '7d' | '30d' | 'custom';

export interface FeedingStats {
  count: number;
  totalAmount: number;
  avgAmount: number;
  avgInterval: number;
  avgIntervalText: string;
}

export interface DiaperStats {
  total: number;
  pee: number;
  poop: number;
}

export interface SleepStats {
  count: number;
  totalMinutes: number;
  totalText: string;
  daytimeMinutes: number;
  daytimeText: string;
  nightMinutes: number;
  nightText: string;
  avgMinutes: number;
  avgText: string;
}

export interface SupplementStats {
  count: number;
  typeStats: { name: string; count: number }[];
}

export interface ActivityStats {
  total: number;
  typeStats: { eventType: string; count: number }[];
}

export interface StatisticsOverview {
  feeding: FeedingStats;
  diaper: DiaperStats;
  sleep: SleepStats;
  supplement: SupplementStats;
  activity: ActivityStats;
}

// ============ 图表 ============
export interface ChartResult {
  xAxis: string[];
  series: { name: string; data: number[] }[];
}

// ============ 体温 ============
export interface TemperatureVo {
  id: number;
  babyId: BabyId;
  temperature: number;
  measureTime: string;
  remark: string | null;
  creatorId: number;
  creator?: RecordCreator;
  createdTime: string;
  updatedTime?: string;
}

export type TempStatus = 'normal' | 'watch' | 'fever' | 'high';

/** 体温状态：正常<=37.0 / 关注37.0-37.3 / 发热37.3-37.9 / 高温>37.9 */
export function getTempStatus(t: number): TempStatus {
  if (t <= 37.0) return 'normal';
  if (t <= 37.3) return 'watch';
  if (t <= 37.9) return 'fever';
  return 'high';
}

export const TEMP_STATUS_LABEL: Record<TempStatus, string> = {
  normal: '正常',
  watch: '关注',
  fever: '发热',
  high: '高温',
};

// ============ 身高体重成长记录 ============
export interface GrowthRecordVo {
  id: number;
  babyId: BabyId;
  /** 身高(cm)，可空（当次可只记体重） */
  height: number | null;
  /** 体重(kg)，可空（当次可只记身高） */
  weight: number | null;
  /** 头围(cm)，预留 */
  headCircumference: number | null;
  measureTime: string;
  remark: string | null;
  creatorId: number;
  creator?: RecordCreator;
  createdTime: string;
  updatedTime?: string;
}

/** 首页展示的最新一次成长测量摘要 */
export interface LatestGrowth {
  height: number | null;
  weight: number | null;
  measureTime: string | null;
}

export type GrowthMetric = 'height' | 'weight';

/** 趋势上的单个测量点（含该月龄参考区间与所处百分比） */
export interface GrowthTrendPoint {
  /** 测量日期 YYYY-MM-DD */
  date: string;
  /** 实测值（身高 cm / 体重 kg） */
  value: number;
  /** 测量时的精确月龄（含小数） */
  monthAge: number;
  /** 同龄参考低位 P3，超出标准覆盖范围时为 null */
  low: number | null;
  /** 同龄参考高位 P97，超出标准覆盖范围时为 null */
  high: number | null;
  /** 处于低位~高位区间的百分比 0–100；无参考区间时为 null；低于低位记 0、高于高位记 100 */
  percent: number | null;
}

/** 身高/体重趋势：三条线（实测 + 参考高位 P97 + 参考低位 P3） */
export interface GrowthTrendVo {
  metric: GrowthMetric;
  unit: 'cm' | 'kg';
  /** X 轴：测量日期（MM-DD，跨年含年份） */
  xAxis: string[];
  actual: (number | null)[];
  low: (number | null)[];
  high: (number | null)[];
  points: GrowthTrendPoint[];
  /** 最新一次测量；无记录时为 null */
  latest: GrowthTrendPoint | null;
  /** 参考标准来源（WHO） */
  sourceUrl: string;
}

// ============ 聚合记录 ============
export interface DailyRecords {
  feeding: FeedingVo[];
  diaper: DiaperVo[];
  sleep: SleepVo[];
  supplement: SupplementVo[];
  activity: ActivityVo[];
  temperature: TemperatureVo[];
  foodAllergy: FoodAllergyRecordVo[];
  growth?: GrowthRecordVo[];
  vaccination?: VaccinationRecord[];
}

// ============ 记录人本地缓存 ============
export interface CurrentUser {
  id: number;
  name: string;
  role: UserRole;
}

export interface BabyMembership {
  creatorId: number;
  role: UserRole;
  name: string;
  isAdmin: boolean;
}

export interface MemberBaby extends BabyVo {
  membership: BabyMembership;
}

export type MembershipStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REMOVED';

export interface FamilyMember {
  accountId: number;
  name: string;
  role: UserRole;
  isAdmin: boolean;
  status: MembershipStatus;
  updatedAt: string;
}

export interface FamilyApplication {
  babyId: BabyId;
  name: string;
  role: UserRole;
  status: Exclude<MembershipStatus, 'APPROVED'>;
  updatedAt: string;
}

export function feedingTypeForComponents(components: FeedingComponent[]): FeedingType {
  return components.length > 1 ? 'MIXED' : components[0];
}

export function componentsForFeeding(record: {
  feedingType: FeedingType;
  components?: FeedingComponent[];
  foods: { id: number }[];
}): FeedingComponent[] {
  if (record.components?.length) return record.components;
  if (record.feedingType === 'MIXED') {
    return ['BREAST_MILK', 'FORMULA', ...(record.foods.length ? ['COMPLEMENTARY_FOOD' as const] : [])];
  }
  return [record.feedingType];
}

// ============ 疫苗接种 ============

export const VACCINATION_INTERVAL_UNITS = { day: '天', week: '周', month: '个月' } as const;
export type VaccinationInterval = { amount: number; unit: keyof typeof VACCINATION_INTERVAL_UNITS };
export type VaccinationInput =
  | { templateKey: string }
  | { name: string; doseCount: number; firstDate?: string; intervals?: Partial<VaccinationInterval>[] };

export interface VaccinationRule {
  label: string;
  oral: boolean;
  interval: string;
}

export interface VaccinationTemplate {
  key: string;
  name: string;
  category: string;
  source: string;
  version: string;
  doses: VaccinationRule[];
}

export const VACCINATION_REMINDER_TEXT = {
  upcoming: '请核对接种证与门诊预约',
  prepare: '备好接种证，按日常习惯安排洗澡，确认出行时间',
  today: '今天计划接种',
  overdue: '计划日期已过，可补录或改期',
} as const;

export const VACCINATION_SUBSCRIPTION_TEXT: Record<string, string> = {
  NONE: '待授权', PENDING: '已授权', PAUSED: '已暂停', RETRYING: '稍后重试', SENDING: '正在发送',
  SENT: '已发送', FAILED: '发送失败', UNKNOWN: '发送结果待确认', CANCELLED: '已取消', EXPIRED: '提醒时段已过',
};

export interface VaccinationSettings {
  enabled: boolean;
  week: boolean;
  prepare: boolean;
  today: boolean;
  time: string;
}

export interface VaccinationNotification {
  daysBefore: 7 | 3 | 0;
  templateId: string | null;
  status: string;
  canSubscribe: boolean;
  scheduled: string;
  active: boolean;
}

export interface VaccinationDose extends VaccinationRule {
  id: number;
  number: number;
  administeredAt: string | null;
  appointment: string | null;
  expired: boolean;
  dueToday: boolean;
  notifications: VaccinationNotification[];
}

export interface VaccinationPlan {
  id: number;
  name: string;
  completed: number;
  overlap: boolean;
  paused: boolean;
  source?: string;
  version?: string;
  doses: VaccinationDose[];
  settings: VaccinationSettings;
  next: {
    doseId: number;
    number: number;
    date: string | null;
    appointment: boolean;
    phase: keyof typeof VACCINATION_REMINDER_TEXT | null;
    notifications: VaccinationNotification[];
  } | null;
}

export interface VaccinationRecord {
  id: number;
  planId: number;
  babyId: string;
  createdTime: string | null;
  updatedTime: string | null;
  name: string;
  number: number;
  administeredAt: string;
  oral: boolean;
  remark?: never;
  creator: { id: number; name: string; role: UserRole } | null;
}

export const vaccinationDoseLabel = (number: number, oral: boolean) => `第 ${number} ${oral ? '剂' : '针'}`;

export const VACCINATION_CHECKLIST = ['儿童预防接种证（疫苗本）', '宝宝医保卡', '家长身份证', '接种门诊要求的其他材料'];

const reminderOptions = [
  { key: 'week', days: 7, label: '预约前 7 天提醒' },
  { key: 'prepare', days: 3, label: '预约前 3 天提醒' },
  { key: 'today', days: 0, label: '接种当日提醒' },
] as const;

function doseAppointment(plan: VaccinationPlan, dose: VaccinationDose) {
  const next = plan.next;
  return dose.appointment ?? (next?.doseId === dose.id && next.appointment ? next.date : null);
}

export function vaccinationPlanDraft(plan: VaccinationPlan) {
  const count = plan.doses.length;
  const oral = plan.doses.some(dose => dose.oral);
  const recorded = plan.doses.some(dose => dose.administeredAt);
  const booked = Math.max(1, ...plan.doses.filter(dose => doseAppointment(plan, dose)).map(dose => dose.number));
  return {
    id: plan.id, name: plan.name, oral, count, originalCount: count, minimum: recorded ? count : booked,
    countHint: recorded ? '已有接种记录，只能在末尾追加。' : booked > 1 ? '已预约的针次不能移除。' : '每次从末尾增加或减少一针。',
    appointments: plan.doses.filter(dose => !dose.administeredAt).map(dose => {
      const date = doseAppointment(plan, dose) || '';
      return { doseId: dose.id as number | null, number: dose.number, title: vaccinationDoseLabel(dose.number, dose.oral),
        date, original: date };
    }),
  };
}

export function adjustVaccinationCount(draft: ReturnType<typeof vaccinationPlanDraft>, step: number) {
  const count = draft.count + step;
  if (Math.abs(step) !== 1 || count < draft.minimum || count > 20) return draft;
  const appointments = draft.appointments.slice();
  if (count > draft.originalCount && !appointments.some(item => item.number === count)) {
    appointments.push({ doseId: null, number: count, title: vaccinationDoseLabel(count, draft.oral), date: '', original: '' });
  }
  return { ...draft, count, appointments };
}

export function vaccinationPlanChanges(draft: ReturnType<typeof vaccinationPlanDraft>) {
  const active = draft.appointments.filter(item => item.number <= draft.count);
  return {
    name: draft.name.trim(),
    ...(draft.count !== draft.originalCount && {
      doseCount: draft.count, originalDoseCount: draft.originalCount,
      addedAppointments: active.filter(item => item.doseId === null).map(item => ({ date: item.date || null })),
    }),
    appointments: active.flatMap(item => item.doseId !== null && item.date !== item.original
      ? [{ doseId: item.doseId, date: item.date || null }] : []),
  };
}

export function vaccinationDeleteMessage(plan: VaccinationPlan) {
  return `将删除当前宝宝的「${plan.name}」接种计划及其全部接种记录（共 ${plan.completed} 条）、预约和提醒。所有家庭成员都将失去这些记录，删除后无法恢复。`;
}

export function vaccinationDetail(plan: VaccinationPlan) {
  const settings = plan.settings ?? { enabled: false, week: true, prepare: true, today: true, time: '08:00' };
  const total = plan.doses.length;
  const remaining = total - plan.completed;
  const doses = plan.doses.map((dose) => {
    const appointment = doseAppointment(plan, dose);
    return {
      ...dose, appointment, title: vaccinationDoseLabel(dose.number, dose.oral),
      state: dose.administeredAt ? '已接种' : dose.expired ? '预约已过期' : appointment ? '已预约' : '未预约',
      action: dose.expired ? '重新预约' : appointment ? '调整预约' : '设置预约',
      estimate: !appointment && plan.next?.doseId === dose.id ? plan.next.date : null,
    };
  });
  const notices = doses.flatMap((dose) => (dose.notifications ?? []).map((note) => ({
    ...note, doseId: dose.id, title: dose.title, targetDate: dose.appointment,
  }))).sort((a, b) => a.scheduled.localeCompare(b.scheduled));
  const options = reminderOptions.map((option) => {
    const items = notices.filter((note) => note.daysBefore === option.days);
    const eligible = items.filter((note) => note.status !== 'EXPIRED' && note.status !== 'SENT');
    const pending = eligible.find((note) => note.canSubscribe);
    const focus = pending ?? eligible.find((note) => !note.active) ?? eligible[0] ?? items[items.length - 1];
    const description = !focus ? '' : !focus.templateId ? '模板未配置' :
      VACCINATION_SUBSCRIPTION_TEXT[focus.status] ?? '待确认';
    return { ...option, checked: settings[option.key], pending, unconfigured: focus && !focus.templateId,
      description: focus && settings[option.key] ? focus.title + ' · ' + description : '' };
  });
  const active = settings.enabled && !!remaining && !plan.paused;
  const upcoming = active ? notices.find((item) => item.active) : null;
  const summary = !remaining ? '全部接种完成，提醒已停止' : plan.paused ? '此计划已暂停' :
    !settings.enabled ? '微信提醒已关闭，保留各项设置' :
    !options.some((option) => option.checked) ? '请开启至少一项提醒' :
    !notices.length ? '设置预约后可在微信小程序授权提醒' :
    options.some((option) => option.checked && option.unconfigured) ? '微信模板未配置，暂无可发送的提醒' :
    notices.some((note) => ['NONE', 'FAILED', 'CANCELLED'].includes(note.status) && options.some((option) =>
      option.days === note.daysBefore && option.checked)) ? '请在微信小程序授权，开关仅保存提醒偏好' : '暂无待发送的提醒';
  return { ...plan, settings, doses, remaining, percent: total ? plan.completed * 100 / total : 0,
    state: !remaining ? '已完成' : plan.completed ? '接种中' : '未开始',
    unit: doses.some((dose) => dose.oral) ? '剂' : '针',
    lastRecorded: doses.filter((dose) => dose.administeredAt).pop()?.id,
    active, options, upcoming, summary };
}

export interface VaccinationReminder {
  id: number;
  doseId: number;
  daysLeft: number;
  name: string;
  date: string;
  phase: keyof typeof VACCINATION_REMINDER_TEXT | 'unbooked';
  number: number;
  oral: boolean;
}

export async function resolveVaccinationReminders(
  reminders: VaccinationReminder[], loadPlans: () => Promise<VaccinationPlan[]>, now = new Date(),
): Promise<VaccinationReminder[]> {
  const incomplete = (item: VaccinationReminder) => !Number.isFinite(item.daysLeft) || !item.doseId;
  if (!reminders.some(incomplete)) return reminders;
  const plans = await loadPlans().catch(() => null);
  if (!plans) return reminders;
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return reminders.flatMap((item): VaccinationReminder[] => {
    if (!incomplete(item)) return [item];
    const plan = plans.find((entry) => entry.id === item.id);
    const dose = plan?.doses.find((entry) => entry.number === item.number);
    if (!plan || plan.paused || !dose || dose.administeredAt) return [];
    const next = plan.next?.doseId === dose.id ? plan.next : null;
    const appointment = doseAppointment(plan, dose);
    const date = appointment || next?.date;
    if (!date) return [];
    const daysLeft = (Date.parse(date + 'T00:00:00Z') - today) / 86400000;
    if (!Number.isFinite(daysLeft) || daysLeft > 7 || (!appointment && daysLeft > 0)) return [];
    const phase = !appointment ? 'unbooked' : daysLeft < 0 ? 'overdue' : daysLeft === 0 ? 'today' :
      daysLeft <= 3 ? 'prepare' : 'upcoming';
    return [{ ...item, doseId: dose.id, date, daysLeft, phase }];
  }).sort((a, b) => a.daysLeft - b.daysLeft || a.doseId - b.doseId);
}

export function vaccinationReminders(plans: VaccinationReminder[]) {
  const cards = plans.flatMap((plan) => {
    const days = plan.daysLeft;
    const legacy = !Number.isFinite(days) || !plan.doseId;
    const unbooked = plan.phase === 'unbooked';
    if (days > 7 || (unbooked && days > 0)) return [];
    const overdue = !legacy && !unbooked && days < 0;
    const today = !legacy && !unbooked && days === 0;
    const tomorrow = !legacy && !unbooked && days === 1;
    const date = new Date(plan.date + 'T00:00:00Z');
    const dateLabel = (date.getUTCMonth() + 1) + '月' + date.getUTCDate() + '日 周' + '日一二三四五六'[date.getUTCDay()];
    return [{
      ...plan, key: plan.id + '-' + plan.number, dateLabel, doseLabel: vaccinationDoseLabel(plan.number, plan.oral),
      priority: !legacy && !unbooked && days >= 0 && days <= 3,
      headline: legacy ? '请核对预约' : unbooked ? '待预约接种' : overdue ? '预约已过期' :
        today ? '今日接种' : tomorrow ? '明天接种' : '还有 ' + days + ' 天',
      tone: overdue ? 'late' : unbooked || tomorrow || today ? 'soon' : 'upcoming',
      status: legacy ? '预约信息暂未同步' : unbooked ? '未预约' : overdue ? '原预约日期' : '已预约',
      hint: overdue ? '请确认是否已完成接种' : unbooked ? '已到推荐接种日期' : tomorrow ? '请提前准备接种所需证件' : '',
      today, overdue, unbooked,
    }];
  });
  return { priority: cards.filter((card) => card.priority), regular: cards.filter((card) => !card.priority) };
}

export type VaccinationCard = ReturnType<typeof vaccinationReminders>['regular'][number];
