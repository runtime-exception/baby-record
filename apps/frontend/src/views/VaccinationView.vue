<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppHeader from '@/components/AppHeader.vue';
import BottomAddBar from '@/components/BottomAddBar.vue';
import ManagementEditor from '@/components/ManagementEditor.vue';
import AppPullToRefresh from '@/design-system/AppPullToRefresh.vue';
import { useAppFeedback } from '@/design-system/feedback';
import AppSheet from '@/design-system/AppSheet.vue';
import { Dialog, DialogPanel } from '@headlessui/vue';
import { vaccinationApi } from '@/api/vaccinations';
import { useBabyStore } from '@/stores/baby';
import { fmtDate, fmtTime } from '@/utils/format';
import {
  VACCINATION_INTERVAL_UNITS, VACCINATION_CHECKLIST, vaccinationDetail, type VaccinationSettings, vaccinationDoseLabel, vaccinationDeleteMessage, vaccinationPlanChanges, vaccinationPlanDraft, adjustVaccinationCount,
  type VaccinationInterval, type VaccinationPlan, type VaccinationTemplate,
} from '@baby-record/shared';

const router = useRouter();
const route = useRoute();
const baby = useBabyStore();
const feedback = useAppFeedback();
const editId = ref(0);
const editDay = ref('');
const editTime = ref('');
const confirming = ref(false);
const managing = ref(false);
const planDraft = ref<ReturnType<typeof vaccinationPlanDraft> | null>(null);
const deletingId = ref<number | null>(null);
const record = computed(() => selected.value?.doses.find((item) => item.id === editId.value && item.administeredAt));
const plans = ref<VaccinationPlan[]>([]);
const templates = ref<VaccinationTemplate[]>([]);
const query = ref('');
const templateQuery = ref('');
const editing = ref<'plan' | 'add' | 'appointment' | null>(null);
const templateKey = ref('');
const name = ref('');
const count = ref(1);
const date = ref('');
const intervals = ref<Partial<VaccinationInterval>[]>([]);
const busy = ref(false);
const loading = ref(false);
const error = ref(false);
let revision = 0;

const selected = computed(() => {
  const plan = plans.value.find((item) => item.id === Number(route.query.id));
  return plan && vaccinationDetail(plan);
});
const appointmentId = ref(0);
const appointment = computed(() => selected.value?.doses.find((dose) => dose.id === appointmentId.value));

async function changeSetting(key: keyof VaccinationSettings, value: boolean | string) {
  const plan = selected.value;
  if (busy.value || !plan?.remaining || value === '') return;
  busy.value = true;
  try { await vaccinationApi.preferences(plan.id, { [key]: value }); await load(); }
  catch { await load(); }
  finally { busy.value = false; }
}
const matching = computed(() => plans.value.filter((plan) => plan.name.includes(query.value.trim())));
const templateMatches = computed(() => templates.value.filter((plan) => plan.name.includes(templateQuery.value.trim())));
const intervalCount = computed(() => Number.isInteger(count.value) ? Math.max(0, Math.min(19, count.value - 1)) : 0);

function intervalAt(index: number) {
  return intervals.value[index] ?? { unit: 'day' as const };
}

function setIntervalAt(index: number, value: Partial<VaccinationInterval>) {
  intervals.value[index] = { ...intervalAt(index), ...value };
}

async function load() {
  const id = ++revision;
  loading.value = true;
  error.value = false;
  try {
    const result = await vaccinationApi.list();
    if (id === revision) plans.value = result;
  } catch {
    if (id === revision) error.value = true;
  } finally {
    if (id === revision) loading.value = false;
  }
}

watch(() => baby.currentBaby?.id, () => {
  managing.value = false;
  deletingId.value = null;
  plans.value = [];
  editing.value = null;
  if (baby.currentBaby) void load();
}, { immediate: true });

async function openAdd() {
  if (busy.value) return;
  templateKey.value = '';
  name.value = '';
  count.value = 1;
  date.value = '';
  intervals.value = [];
  templateQuery.value = '';
  editing.value = 'add';
  try { templates.value = await vaccinationApi.templates(); } catch { templates.value = []; }
}

watch(() => route.query.add, (add) => { if (add === '1') void openAdd(); }, { immediate: true });

watch([selected, () => route.query.appointment], ([plan, requested]) => {
  if (!plan || !requested) return;
  const dose = plan.doses.find((item) => item.id === Number(requested));
  if (dose && !dose.administeredAt) {
    appointmentId.value = dose.id;
    date.value = dose.appointment || '';
    editing.value = 'appointment';
  }
  void router.replace({ query: { id: plan.id } });
}, { immediate: true });

function closeEditor() {
  if (busy.value) return;
  editing.value = null;
  if (route.query.add) void router.replace({ query: {} });
}

async function save() {
  if (busy.value) return;
  const scope = baby.currentBaby?.id;
  if (editing.value === 'appointment' && (!appointment.value || appointment.value.administeredAt)) {
    return feedback.warning('接种状态已改变，请重新选择针次');
  }
  if (editing.value === 'add' && templateKey.value === 'custom' && (!name.value.trim() || !Number.isInteger(count.value) || count.value < 1 || count.value > 20)) {
    return feedback.warning('请输入疫苗名称和 1–20 之间的总剂数');
  }
  busy.value = true;
  try {
    if (editing.value === 'plan') {
      const draft = planDraft.value;
      if (!draft || draft.id !== selected.value?.id) return feedback.warning('计划已变更，请刷新后重试');
      const changes = vaccinationPlanChanges(draft);
      if (!changes.name) return feedback.warning('请输入计划名称');
      await vaccinationApi.editPlan(draft.id, changes);
      feedback.success('疫苗计划已更新');
    } else if (editing.value === 'appointment' && appointment.value) {
      await vaccinationApi.appointment(appointment.value.id, date.value || null);
      feedback.success('预约日期已更新');
    } else {
      const { id } = await vaccinationApi.create(templateKey.value !== 'custom' ? { templateKey: templateKey.value } : {
        name: name.value.trim(), doseCount: count.value, firstDate: date.value || undefined,
        intervals: Array.from({ length: intervalCount.value }, (_, index) => intervalAt(index).amount ? intervalAt(index) : {}),
      });
      if (scope !== baby.currentBaby?.id) return;
      feedback.success('疫苗已添加');
      if (route.query.recordTime) {
        await router.replace({ name: 'record-vaccination', query: { plan: id, time: route.query.recordTime } });
        return;
      }
      await router.replace({ query: { id } });
    }
    editing.value = null;
    await load();
  } catch { /* 保留表单供重试。 */ }
  finally { busy.value = false; }
}

async function deletePlan() {
  const plan = selected.value;
  const babyId = baby.currentBaby?.id;
  if (busy.value || !babyId || !plan || deletingId.value !== plan.id) return;
  busy.value = true;
  try {
    await vaccinationApi.deletePlan(plan.id);
    if (baby.currentBaby?.id !== babyId) return;
    plans.value = plans.value.filter((item) => item.id !== plan.id);
    if (Number(route.query.id) === plan.id) {
      query.value = '';
      await router.replace({ query: {} });
    }
    feedback.success('已删除疫苗计划');
    await load();
  } catch { /* 请求层提示。 */ }
  finally { deletingId.value = null; busy.value = false; }
}

async function pause(plan: VaccinationPlan) {
  if (busy.value) return;
  busy.value = true;
  try { await vaccinationApi.pause(plan.id, !plan.paused); await load(); }
  catch { /* 请求层提示。 */ }
  finally { busy.value = false; }
}

function editRecord(id: number, actual: string) {
  editId.value = id;
  editDay.value = fmtDate(actual);
  editTime.value = fmtTime(actual);
  confirming.value = false;
}

async function updateRecord(remove = false) {
  const dose = record.value;
  if (busy.value || !dose?.administeredAt || (remove && (!confirming.value || selected.value?.lastRecorded !== dose.id))) return;
  const actual = new Date(editDay.value + 'T' + editTime.value + ':00');
  if (!remove) {
    if (!Number.isFinite(+actual) || +actual > Date.now()) return feedback.warning('请填写不晚于当前时间的接种日期和时间');
    if (editDay.value === fmtDate(dose.administeredAt) && editTime.value === fmtTime(dose.administeredAt)) {
      editId.value = 0;
      return;
    }
  }
  busy.value = true;
  try {
    if (remove) await vaccinationApi.remove(dose.id);
    else await vaccinationApi.record(dose.id, actual.toISOString(), true);
    editId.value = 0;
    feedback.success(remove ? '已撤销接种记录' : '接种时间已更新');
    await load();
  } catch { /* 保留编辑内容供重试 */ }
  finally { confirming.value = false; busy.value = false; }
}
</script>

<template>
  <AppPullToRefresh @refresh="load">
    <div>
      <AppHeader :title="selected?.name ?? '疫苗接种'" :subtitle="baby.currentBaby?.name" show-back />
      <main class="px-5 mt-4 space-y-3 pb-20">
        <p v-if="loading" class="py-8 text-center text-ios-secondary">加载中…</p>
        <button v-else-if="error" class="w-full py-8 text-ios-blue" @click="load">加载失败，点击重试</button>
        <template v-else-if="selected">
          <RouterLink to="/profile/vaccinations" class="text-sm text-ios-blue">查看全部疫苗</RouterLink>
          <section class="space-y-3 rounded-2xl bg-ios-card p-4 text-sm">
            <h2 class="font-semibold">接种进度</h2>
            <div class="flex items-center justify-between">
              <p class="text-ios-secondary"><strong class="text-2xl font-medium text-emerald-600">{{ selected.completed }}</strong> / {{ selected.doses.length }} {{ selected.unit }}</p>
              <span :class="selected.completed ? 'text-emerald-600 dark:text-emerald-400' : 'text-ios-secondary'">{{ selected.state }}</span>
            </div>
            <div class="h-2 rounded-full bg-ios-fill" role="progressbar" aria-label="接种进度" :aria-valuenow="selected.completed" :aria-valuemax="selected.doses.length" aria-valuemin="0">
              <div class="h-full rounded-full bg-emerald-600" :style="{ width: selected.percent + '%' }"></div>
            </div>
            <div class="flex justify-between text-xs text-ios-secondary"><span>已接种 {{ selected.completed }} {{ selected.unit }}</span><span>剩余 {{ selected.remaining }} {{ selected.unit }}</span></div>
          </section>
          <section class="rounded-2xl bg-ios-card p-4 text-sm">
            <h2 class="flex items-center justify-between font-semibold">提醒设置
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 10a7 7 0 0 1 14 0c0 4 2 5 2 7H3c0-2 2-3 2-7Zm4 9a3 3 0 0 0 6 0"/></svg>
            </h2>
            <template v-if="selected.remaining">
              <div class="mb-2 flex items-center justify-between border-b border-ios-separator/60 py-4 font-semibold">
                微信接种提醒
                <button role="switch" class="toggle" aria-label="微信接种提醒" :aria-checked="selected.active" :disabled="busy || selected.paused" @click="changeSetting('enabled', !selected.active)"></button>
              </div>
              <div v-for="option in selected.options" :key="option.key" class="flex items-center justify-between gap-3 py-2">
                <div>
                  <p>{{ option.label }}</p>
                  <input v-if="option.key === 'today'" aria-label="当日提醒时间" class="mt-1 text-xs text-ios-secondary" type="time" :value="selected.settings.time" :disabled="busy || !selected.active || !option.checked" @change="changeSetting('time', ($event.target as HTMLInputElement).value)" />
                  <p v-if="selected.active && option.description" class="mt-1 text-xs text-ios-secondary">{{ option.description }}</p>
                </div>
                <button role="switch" class="toggle" :aria-label="option.label" :aria-checked="option.checked" :disabled="busy || !selected.active" @click="changeSetting(option.key, !option.checked)"></button>
              </div>
            </template>
            <div class="mt-3 space-y-1 rounded-xl bg-ios-fill p-3 text-xs text-ios-secondary">
              <template v-if="selected.upcoming">
                <p>下次提醒</p>
                <p class="text-sm font-medium text-ios-label">{{ selected.upcoming.scheduled }}</p>
                <p>{{ selected.name }} · {{ selected.upcoming.title }}</p>
              </template>
              <p v-else>{{ selected.summary }}</p>
              <button v-if="selected.remaining && (selected.paused || selected.overlap)" class="text-ios-blue" :disabled="busy" @click="pause(selected)">{{ selected.paused ? '恢复家庭计划' : '暂停重复计划' }}</button>
            </div>
          </section>
          <section class="rounded-2xl bg-ios-card px-4 pt-4 text-sm">
            <h2 class="font-semibold">接种记录</h2>
            <p v-if="selected.overlap && selected.remaining" class="mt-2 text-ios-secondary">疫苗成分有重叠，请按门诊安排预约。</p>
            <div class="divide-y divide-ios-separator/60">
              <article v-for="dose in selected.doses" :key="dose.id" class="py-4">
                <div class="flex items-center justify-between" :class="dose.administeredAt ? 'text-emerald-600 dark:text-emerald-400' : dose.expired ? 'text-orange-600 dark:text-orange-400' : dose.appointment ? 'text-ios-blue' : 'text-ios-secondary'">
                  <div class="flex items-center gap-2">
                    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="10" cy="10" r="8.5"/><path v-if="dose.administeredAt" d="m6 10 3 3 5-6"/><path v-else-if="dose.appointment" d="M10 5v5l3 2"/></svg>
                    <h3 class="text-base font-bold text-ios-label">{{ dose.title }}</h3>
                  </div>
                  <span class="text-[13px]">{{ dose.state }}</span>
                </div>
                <div class="mt-2 ml-6 space-y-2 text-[13px] text-ios-secondary">
                  <p v-if="dose.label">推荐接种年龄　{{ dose.label }}</p>
                  <p v-if="dose.interval">{{ dose.interval }}</p>
                  <div v-if="dose.administeredAt" class="flex items-center justify-between gap-2 text-sm">
                    <span>接种时间　<span class="text-ios-label">{{ fmtDate(dose.administeredAt) }} {{ fmtTime(dose.administeredAt) }}</span></span>
                    <button class="shrink-0 text-ios-blue" :disabled="busy" @click="editRecord(dose.id, dose.administeredAt)">修改</button>
                  </div>
                  <p v-else-if="dose.appointment" class="text-ios-label">{{ dose.expired ? '原预约日期' : '预约日期' }}　{{ dose.appointment }}{{ dose.expired ? ' · 未接种' : '' }}</p>
                  <p v-else-if="dose.estimate">预计日期　{{ dose.estimate }}</p>
                </div>
                <div v-if="dose.dueToday" class="my-3 space-y-2 rounded-xl bg-ios-fill p-3">
                  <h4 class="font-semibold">出门前请检查随身物品</h4>
                  <label v-for="item in VACCINATION_CHECKLIST" :key="item" class="flex items-center gap-2 text-xs"><input type="checkbox" />{{ item }}</label>
                </div>
                <div v-if="!dose.administeredAt" class="mt-2 flex items-center justify-end gap-4 text-ios-blue">
                  <button :class="!dose.appointment || dose.expired ? 'order-last rounded-lg bg-ios-blue px-3 py-2 text-white' : ''" :disabled="busy" @click="appointmentId = dose.id; date = dose.appointment || ''; editing = 'appointment'">{{ dose.action }}</button>
                  <RouterLink :class="dose.appointment && !dose.expired ? 'rounded-lg bg-ios-blue px-3 py-2 text-white' : ''" :to="{ name: 'record-vaccination', query: { plan: selected.id, pending: dose.id, from: selected.id } }">记录接种</RouterLink>
                </div>
              </article>
            </div>
          </section>
          <a v-if="selected.source" :href="selected.source" target="_blank" rel="noopener noreferrer" class="block text-center text-xs text-ios-secondary">接种程序来源 · {{ selected.version }}</a>
          <button class="w-full rounded-2xl bg-ios-card py-3 text-sm text-ios-blue" :disabled="busy" @click="managing = true">管理疫苗计划</button>
          <AppSheet :open="managing" title="管理疫苗计划" @close="managing = false">
            <div class="space-y-3 px-5 text-center">
              <p class="text-sm text-ios-secondary">{{ baby.currentBaby?.name }} · {{ selected.name }}</p>
              <div class="divide-y divide-ios-separator rounded-2xl bg-ios-card">
                <button class="block w-full py-3 text-ios-blue" @click="managing = false; planDraft = vaccinationPlanDraft(selected); editing = 'plan'">编辑疫苗计划</button>
                <button class="block w-full py-3 text-red-500" @click="managing = false; deletingId = selected.id">删除疫苗计划</button>
              </div>
              <button class="w-full rounded-2xl bg-ios-card py-3 font-semibold" @click="managing = false">取消</button>
            </div>
          </AppSheet>
          <Dialog :open="deletingId === selected.id" class="fixed inset-0 z-[100] grid place-items-center bg-black/40" @close="!busy && (deletingId = null)">
            <DialogPanel class="w-80 max-w-[90vw] rounded-2xl bg-ios-card p-4" aria-label="删除疫苗计划">
              <h3 class="text-center text-lg font-semibold">删除疫苗计划？</h3>
              <p class="my-4 break-words text-sm text-ios-secondary">{{ vaccinationDeleteMessage(selected) }}</p>
              <div class="grid grid-cols-2 divide-x divide-ios-separator border-t border-ios-separator pt-3">
                <button class="text-ios-blue" :disabled="busy" @click="deletingId = null">取消</button>
                <button class="font-semibold text-red-500" :disabled="busy" @click="deletePlan">确认删除</button>
              </div>
            </DialogPanel>
          </Dialog>
        </template>
        <template v-else>
          <input v-model="query" type="search" placeholder="搜索疫苗" aria-label="搜索疫苗" class="w-full rounded-2xl bg-ios-card p-3" />
          <section class="divide-y divide-ios-separator/60 rounded-3xl bg-ios-card shadow-card">
            <RouterLink v-for="plan in matching" :key="plan.id" :to="{ query: { id: plan.id } }" class="flex items-center justify-between gap-3 px-4 py-4">
              <div>
                <p class="text-sm font-semibold">{{ plan.name }}</p>
                <p v-if="plan.next" class="mt-1 text-xs text-ios-secondary">{{ plan.next.date ? vaccinationDoseLabel(plan.next.number, plan.doses[plan.next.number - 1].oral) + (plan.next.appointment ? ' · 预约 ' : ' · 预计 ') + plan.next.date : '待填写日期' }}{{ plan.paused ? ' · 提醒已暂停' : '' }}</p>
              </div>
              <span class="shrink-0 font-semibold" :class="!plan.next ? 'text-ios-green' : plan.completed ? 'text-[#8a5d00] dark:text-ios-yellow' : 'text-ios-secondary'">
                {{ plan.completed }}/{{ plan.doses.length }}
                <span class="block text-xs">{{ !plan.next ? '已完成' : plan.completed ? '接种中' : '未开始' }}</span>
              </span>
            </RouterLink>
            <p v-if="!matching.length" class="py-8 text-center text-sm text-ios-secondary">{{ query ? '没有匹配的疫苗' : '还没有添加疫苗' }}</p>
          </section>
        </template>
      </main>
      <BottomAddBar v-if="!selected" label="添加疫苗" :disabled="busy || loading" @add="openAdd" />
      <AppSheet :open="!!record" title="修改接种记录" :dismissible="!busy" @close="editId = 0">
        <div v-if="record && selected" class="px-5 pb-3">
          <h4 class="mt-3 font-semibold">{{ selected.name }} · {{ record.title }}</h4>
          <p class="mt-1 text-sm text-ios-secondary">修改实际接种日期及时间</p>
          <div class="my-4 divide-y divide-ios-separator rounded-xl bg-ios-fill px-3">
            <label class="flex items-center justify-between py-3">接种日期<input v-model="editDay" type="date" :max="fmtDate(new Date())" :disabled="busy" /></label>
            <label class="flex items-center justify-between py-3">接种时间<input v-model="editTime" type="time" :disabled="busy" /></label>
          </div>
          <button class="w-full rounded-xl bg-ios-blue py-3 font-semibold text-white" :disabled="busy" @click="updateRecord()">保存修改</button>
          <div v-if="selected.lastRecorded === record.id" class="mt-5 text-center text-sm">
            <button class="py-1 text-red-500" :disabled="busy" @click="confirming = true">撤销接种记录</button>
            <p class="text-ios-secondary">仅在接种记录填写错误时使用</p>
          </div>
          <Dialog :open="confirming" class="fixed inset-0 z-[100] grid place-items-center bg-black/40" @close="!busy && (confirming = false)">
            <DialogPanel class="w-80 max-w-[90vw] rounded-2xl bg-ios-card p-4">
              <h3 class="text-center text-lg font-semibold">撤销接种记录？</h3>
              <p class="my-4 text-sm text-ios-secondary">撤销后，{{ selected.name }} {{ record.title }} 将恢复为未接种状态，接种进度及后续提醒将重新计算。</p>
              <div class="grid grid-cols-2 divide-x divide-ios-separator border-t border-ios-separator pt-3">
                <button class="text-ios-blue" :disabled="busy" @click="confirming = false">取消</button>
                <button class="font-semibold text-red-500" :disabled="busy" @click="updateRecord(true)">确认撤销</button>
              </div>
            </DialogPanel>
          </Dialog>
        </div>
      </AppSheet>
      <ManagementEditor :open="!!editing" :title="editing === 'plan' ? '编辑疫苗计划' : editing === 'add' ? '添加疫苗' : (appointment?.title ?? '') + '预约'" :busy="busy" :save-disabled="editing === 'add' && !templateKey" @cancel="closeEditor" @save="save">
        <template v-if="editing === 'plan' && planDraft">
          <p class="text-sm text-ios-secondary">仅修改当前宝宝的计划，系统模板和已接种时间保持不变。</p>
          <label class="block">计划名称
            <input v-model="planDraft.name" maxlength="80" class="mt-1 w-full rounded-xl bg-ios-fill p-3" />
          </label>
          <div class="flex items-center justify-between">
            <span>接种总数</span>
            <div class="flex items-center gap-3">
              <button type="button" class="size-10 rounded-xl bg-ios-fill text-xl text-ios-blue disabled:opacity-30" aria-label="减少一剂" :disabled="planDraft.count <= planDraft.minimum" @click="planDraft = adjustVaccinationCount(planDraft, -1)">−</button>
              <strong class="min-w-10 text-center">{{ planDraft.count }} {{ planDraft.oral ? '剂' : '针' }}</strong>
              <button type="button" class="size-10 rounded-xl bg-ios-fill text-xl text-ios-blue disabled:opacity-30" aria-label="增加一剂" :disabled="planDraft.count >= 20" @click="planDraft = adjustVaccinationCount(planDraft, 1)">＋</button>
            </div>
          </div>
          <p class="text-xs text-ios-secondary">{{ planDraft.count === 20 ? '已达 20 剂上限。' : planDraft.countHint }}</p>
          <div v-for="item in planDraft.appointments" v-show="item.number <= planDraft.count" :key="item.number" class="flex items-center justify-between gap-2">
            <label class="flex flex-1 items-center justify-between">{{ item.title }}预约日期{{ item.doseId ? '' : '（新增）' }}
              <input v-model="item.date" type="date" class="rounded-xl bg-ios-fill p-2" />
            </label>
            <button v-if="item.date" type="button" class="text-sm text-ios-blue" @click="item.date = ''">清除</button>
          </div>
        </template>
        <template v-else-if="editing === 'add'">
          <div class="flex gap-3">
            <button type="button" class="rounded-xl bg-ios-fill p-2 text-sm" :aria-pressed="templateKey !== 'custom'" @click="templateKey = ''">常见疫苗</button>
            <button type="button" class="rounded-xl bg-ios-fill p-2 text-sm" :aria-pressed="templateKey === 'custom'" @click="templateKey = 'custom'; date = ''">自定义疫苗</button>
          </div>
          <div v-if="templateKey !== 'custom'" class="space-y-2">
            <input v-model="templateQuery" type="search" aria-label="搜索预设" placeholder="搜索预设" class="w-full rounded-xl bg-ios-fill p-2" />
            <label v-for="template in templateMatches" :key="template.key" class="flex items-start gap-3 rounded-xl bg-ios-fill p-3">
              <input v-model="templateKey" type="radio" :value="template.key" class="mt-1" />
              <span><strong class="block text-sm">{{ template.name }}</strong>
                <span class="block text-xs text-ios-secondary">{{ template.category }} · {{ template.doses.length }} 剂</span>
                <span v-for="(dose, index) in template.doses" :key="index" class="block text-xs text-ios-secondary">{{ dose.label }}{{ dose.interval ? ' · ' + dose.interval : '' }}</span>
              </span>
            </label>
            <p v-if="!templateMatches.length" class="text-sm text-ios-secondary">没有可显示的预设</p>
          </div>
          <div v-else class="space-y-3 text-sm">
            <label class="block">疫苗名称 <input v-model="name" maxlength="80" placeholder="输入名称" class="w-full rounded-xl bg-ios-fill p-3" /></label>
            <label class="block">总剂数 <input v-model.number="count" type="number" min="1" max="20" class="w-full rounded-xl bg-ios-fill p-3" /></label>
            <label class="block">首针日期（可选）<input v-model="date" type="date" class="w-full rounded-xl bg-ios-fill p-3" /></label>
            <div v-for="index in intervalCount" :key="index" class="grid grid-cols-[1fr_5rem_5rem] items-center gap-2">
              <label :for="'dose-gap-' + index">第 {{ index + 1 }} 针与上一针间隔</label>
              <input :id="'dose-gap-' + index" :value="intervalAt(index - 1).amount" type="number" min="1" placeholder="可选" class="min-w-0 rounded-xl bg-ios-fill p-2" @input="setIntervalAt(index - 1, { amount: Number(($event.target as HTMLInputElement).value) || undefined })" />
              <select :value="intervalAt(index - 1).unit" :aria-label="'第 ' + (index + 1) + ' 针的间隔单位'" class="min-w-0 rounded-xl bg-ios-fill p-2" @change="setIntervalAt(index - 1, { unit: ($event.target as HTMLSelectElement).value as VaccinationInterval['unit'] })">
                <option v-for="(label, key) in VACCINATION_INTERVAL_UNITS" :key="key" :value="key">{{ label }}</option>
              </select>
            </div>
          </div>
        </template>
        <label v-else class="block text-sm">预约日期
          <input v-model="date" type="date" class="w-full rounded-xl bg-ios-fill p-3" />
          <button v-if="date" type="button" class="mt-2 text-ios-blue" @click="date = ''">清除预约日</button>
        </label>
      </ManagementEditor>
    </div>
  </AppPullToRefresh>
</template>

<style scoped>
.toggle { width: 44px; height: 26px; border-radius: 99px; background: #8e8e9366; padding: 3px; flex: none; }
.toggle::after { content: ''; display: block; background: white; border-radius: 50%; width: 20px; height: 20px; box-shadow: 0 1px 4px #0002; }
.toggle[aria-checked="true"] { background: #07c160; }
.toggle[aria-checked="true"]::after { transform: translateX(18px); }
.toggle:disabled { opacity: .5; }
</style>
