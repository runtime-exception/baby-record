import { localDay } from '../scheduled-tasks/schedule';

export type Interval = { amount: number; unit: 'day' | 'week' | 'month' };
type DoseRule = {
  label: string;
  age?: Interval;
  limits?: { from: number; min: Interval; max?: Interval }[];
  latestAge?: { interval: Interval; exclusive?: boolean };
  oral?: boolean;
};
export type Program = {
  source?: string;
  version?: string;
  components?: string[];
  doses: DoseRule[];
};

const day = (amount: number): Interval => ({ amount, unit: 'day' });
const week = (amount: number): Interval => ({ amount, unit: 'week' });
const month = (amount: number): Interval => ({ amount, unit: 'month' });
const age = (months: number, label = months < 24 ? `${months} 月龄` : `${months / 12} 周岁`): DoseRule => ({ age: month(months), label });
const after = (rule: DoseRule, from: number, min: Interval, max?: Interval): DoseRule =>
  ({ ...rule, limits: [...(rule.limits ?? []), { from, min, max }] });
const before = (rule: DoseRule, interval: Interval, exclusive = true): DoseRule =>
  ({ ...rule, latestAge: { interval, exclusive } });
const china = 'https://www.cqcdc.cn/uploads/ueditor/file/20260708/1783502527109709.pdf';
const pentaxim = 'https://www.sanofi.cn/assets/dot-cn/pages/docs/your-health/vaccine-publications/repackaging-pentaxim-20250816.pdf#page=4';
const prevenar = 'https://labeling.pfizer.com/ShowLabeling.aspx?id=14515#page=1';
const rotateq = 'https://www.msdchina.com.cn/Product/';
const preset = (key: string, name: string, doses: DoseRule[], components: string[], source = china, version = '2026 年版') =>
  ({ key, name, source, version, components, doses, category: source === china ? '免疫规划疫苗' : '自费疫苗' });

export const catalog = [
  preset('hepb', '乙肝疫苗', [age(0, '出生后 24 小时内'), after(age(1), 1, day(28)),
    after(after(age(6), 2, day(60)), 1, month(4))], ['hepb']),
  preset('bcg', '卡介苗', [before(age(0, '出生时'), month(3))], ['bcg']),
  preset('polio', '脊灰疫苗（IPV → bOPV）', [age(2, '2 月龄 · IPV'), after(age(3, '3 月龄 · IPV'), 1, day(28)),
    after({ ...age(4, '4 月龄 · bOPV'), oral: true }, 2, day(28)),
    after({ ...age(48, '4 周岁 · bOPV'), oral: true }, 3, day(28))], ['polio']),
  preset('dtap', '百白破疫苗', [before(age(2), month(84)), before(after(age(4), 1, day(28)), month(84)),
    before(after(age(6), 2, day(28)), month(84)), before(after(age(18), 3, month(6)), month(84)),
    before(after(age(72), 4, month(12)), month(84))], ['dtap']),
  preset('mmr', '麻腮风疫苗', [age(8), after(age(18), 1, day(28))], ['mmr']),
  preset('je-live', '乙脑减毒活疫苗', [age(8), after(age(24), 1, month(12))], ['je']),
  preset('je-inactive', '乙脑灭活疫苗', [age(8), after(age(8, '8 月龄 · 首剂后 7–10 天'), 1, day(7), day(10)),
    after(age(24), 2, month(1)), after(age(72), 3, month(36))], ['je']),
  preset('meningococcal', '流脑疫苗（A 群 → A 群 C 群）', [
    before(age(6, '6 月龄 · A 群'), month(24)), before(after(age(9, '9 月龄 · A 群'), 1, month(3)), month(24)),
    after(age(36, '3 周岁 · A 群 C 群'), 2, month(12)), after(age(72, '6 周岁 · A 群 C 群'), 3, month(36)),
  ], ['meningococcal']),
  preset('hepa-live', '甲肝减毒活疫苗', [age(18)], ['hepa']),
  preset('hepa-inactive', '甲肝灭活疫苗', [age(18), after(age(24), 1, month(6))], ['hepa']),
  ...[2, 3].map((start) => preset('pentaxim-' + start, `五联疫苗（潘太欣 · ${start} 月龄起始）`, [
    before(age(start), month(start + 1)), after(age(start + 1), 1, month(1)),
    after(age(start + 2), 2, month(1)), before(after(age(18), 3, month(6)), month(24)),
  ], ['polio', 'dtap', 'hib'], pentaxim, '2025-08 说明书')),
  preset('pcv13-early', '13 价肺炎球菌疫苗（沛儿 13 · 6 周至 6 月龄起始）', [
    before(age(2, '常规 2 月龄，最早 6 周龄'), month(7)), after(age(4), 1, day(28)),
    after(age(6), 2, day(28)), before(after(age(12, '12–15 月龄'), 3, month(2)), month(16)),
  ], ['pcv13'], prevenar, '2026-02-07 说明书'),
  preset('pcv13-7', '13 价肺炎球菌疫苗（沛儿 13 · 7–11 月龄起始）', [
    before(age(7, '7–11 月龄'), month(12)), after({ label: '首剂后至少 1 个月' }, 1, month(1)),
    before(after(age(12, '满 12 月龄，且与上剂间隔至少 2 个月'), 2, month(2)), month(24)),
  ], ['pcv13'], prevenar, '2026-02-07 说明书'),
  preset('pcv13-12', '13 价肺炎球菌疫苗（沛儿 13 · 12–23 月龄起始）', [
    before(age(12, '12–23 月龄'), month(24)), before(after({ label: '首剂后至少 2 个月' }, 1, month(2)), month(72)),
  ], ['pcv13'], prevenar, '2026-02-07 说明书'),
  preset('pcv13-24', '13 价肺炎球菌疫苗（沛儿 13 · 2–5 周岁起始）', [
    before(age(24, '2–5 周岁'), month(72)),
  ], ['pcv13'], prevenar, '2026-02-07 说明书'),
  preset('rv5', '五价轮状病毒疫苗（乐儿德）', [
    before({ age: week(6), label: '6–12 周龄', oral: true }, week(12), false),
    before(after({ label: '首剂后 4–10 周', oral: true }, 1, week(4), week(10)), week(28), false),
    before(after({ label: '上一剂后 4–10 周，最晚 32 周龄', oral: true }, 2, week(4), week(10)), week(32), false),
  ], ['rotavirus'], rotateq, '2026-02-05 说明书'),
];

export function addDate(date: string, { amount, unit }: Interval): string {
  const value = new Date(date + 'T00:00:00Z');
  if (unit === 'month') {
    const dateOfMonth = value.getUTCDate();
    value.setUTCMonth(value.getUTCMonth() + amount + 1, 0);
    value.setUTCDate(Math.min(dateOfMonth, value.getUTCDate()));
  } else {
    value.setUTCDate(value.getUTCDate() + amount * (unit === 'week' ? 7 : 1));
  }
  return value.toISOString().slice(0, 10);
}

export const dateOnly = (date: Date) => date.toISOString().slice(0, 10);

export function estimate(rule: DoseRule, birth: string, actual: Date[], today: string) {
  const candidates = rule.age ? [addDate(birth, rule.age)] : [];
  const latest = rule.latestAge
    ? [addDate(addDate(birth, rule.latestAge.interval), day(rule.latestAge.exclusive ? -1 : 0))] : [];
  for (const { from, min, max } of rule.limits ?? []) {
    const previous = actual[from - 1];
    if (!previous) return null;
    const date = localDay(previous);
    candidates.push(addDate(date, min));
    if (max) latest.push(addDate(date, max));
  }
  const target = candidates.sort().at(-1);
  if (!target || latest.some((limit) => target > limit || today > limit)) return null;
  return target;
}

export type LeadTime = 7 | 3 | 0;
export const reminderKeys = { 7: 'week', 3: 'prepare', 0: 'today' } as const;

export function reminderWindow(target: string, daysBefore: LeadTime, time = '08:00') {
  const date = addDate(target, day(-daysBefore));
  const clock = daysBefore === 0 ? time : '09:00';
  const start = new Date(date + 'T' + clock + ':00');
  return { start, clock, end: new Date(+start + 60_000), local: date + ' ' + clock };
}

export function reminderPhase(target: string, today: string) {
  if (today > target) return 'overdue';
  if (today === target) return 'today';
  if (today >= addDate(target, day(-3))) return 'prepare';
  if (today >= addDate(target, day(-7))) return 'upcoming';
  return null;
}

const units = { day: '天', week: '周', month: '个月' };
export function displayProgram(program: Program) {
  return program.doses.map(({ label, oral, limits }) => ({
    label,
    oral: oral ?? false,
    interval: (limits ?? []).map(({ from, min, max }) =>
      `距第 ${from} 剂至少 ${min.amount} ${units[min.unit]}` +
      (max ? `，至多 ${max.amount} ${units[max.unit]}` : '')).join('；'),
  }));
}
