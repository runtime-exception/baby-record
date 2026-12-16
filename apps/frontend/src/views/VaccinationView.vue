<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppHeader from '@/components/AppHeader.vue';
import BottomAddBar from '@/components/BottomAddBar.vue';
import ManagementEditor from '@/components/ManagementEditor.vue';
import AppPullToRefresh from '@/design-system/AppPullToRefresh.vue';
import { useAppFeedback } from '@/design-system/feedback';
import { useAppDialog } from '@/design-system/dialog';
import { vaccinationApi } from '@/api/vaccinations';
import { useBabyStore } from '@/stores/baby';
import { fmtDate, fmtTime } from '@/utils/format';
import {
  VACCINATION_INTERVAL_UNITS, VACCINATION_SUBSCRIPTION_TEXT, vaccinationDoseLabel,
  type VaccinationInterval, type VaccinationPlan, type VaccinationTemplate,
} from '@baby-record/shared';

const router = useRouter();
const route = useRoute();
const baby = useBabyStore();
const feedback = useAppFeedback();
const dialog = useAppDialog();
const plans = ref<VaccinationPlan[]>([]);
const templates = ref<VaccinationTemplate[]>([]);
const query = ref('');
const templateQuery = ref('');
const editing = ref<'add' | 'appointment' | null>(null);
const templateKey = ref('');
const name = ref('');
const count = ref(1);
const date = ref('');
const intervals = ref<Partial<VaccinationInterval>[]>([]);
const busy = ref(false);
const loading = ref(false);
const error = ref(false);
let revision = 0;

const selected = computed(() => plans.value.find((plan) => plan.id === Number(route.query.id)));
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

function closeEditor() {
  if (busy.value) return;
  editing.value = null;
  if (route.query.add) void router.replace({ query: {} });
}

async function save() {
  if (busy.value) return;
  const scope = baby.currentBaby?.id;
  const appointment = editing.value === 'appointment' ? selected.value?.next : undefined;
  if (!appointment && templateKey.value === 'custom' && (!name.value.trim() || !Number.isInteger(count.value) || count.value < 1 || count.value > 20)) {
    return feedback.warning('请输入疫苗名称和 1–20 之间的总剂数');
  }
  busy.value = true;
  try {
    if (appointment) {
      await vaccinationApi.appointment(appointment.doseId, date.value || null);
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

async function pause(plan: VaccinationPlan) {
  if (busy.value) return;
  busy.value = true;
  try { await vaccinationApi.pause(plan.id, !plan.paused); await load(); }
  catch { /* 请求层提示。 */ }
  finally { busy.value = false; }
}

async function undo(plan: VaccinationPlan) {
  const id = plan.doses[plan.completed - 1]?.id;
  const scope = baby.currentBaby?.id;
  if (busy.value || !id || !await dialog.confirm({ title: '撤销接种记录', content: '撤销最近一剂后，进度和下一剂提醒将重新计算。' })
    || scope !== baby.currentBaby?.id || busy.value) return;
  busy.value = true;
  try { await vaccinationApi.remove(id); await load(); }
  catch { /* 请求层提示。 */ }
  finally { busy.value = false; }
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
          <section class="rounded-3xl bg-ios-card p-4 shadow-card">
            <div class="flex items-center justify-between gap-2">
              <p class="font-semibold" :class="!selected.next ? 'text-ios-green' : selected.completed ? 'text-[#8a5d00] dark:text-ios-yellow' : 'text-ios-secondary'">
                {{ selected.completed }}/{{ selected.doses.length }} · {{ !selected.next ? '已完成' : selected.completed ? '接种中' : '未开始' }}
              </p>
              <button v-if="selected.next" class="text-sm text-ios-blue" :disabled="busy" @click="pause(selected)">{{ selected.paused ? '恢复提醒' : '暂停提醒' }}</button>
            </div>
            <p v-if="selected.overlap && selected.next" class="mt-2 text-sm text-ios-secondary">与已添加的疫苗存在成分重叠。请按门诊安排填写预约日，并暂停重复计划的提醒。</p>
            <div v-if="selected.next" class="mt-3 space-y-2 text-sm">
              <p>{{ selected.next.date ? (selected.next.appointment ? '门诊预约日 ' : '预计日期 ') + selected.next.date : selected.version ? '请按门诊安排填写日期' : '待填写日期' }}</p>
              <p v-if="selected.paused" class="text-ios-secondary">提醒已暂停</p>
              <div class="flex flex-wrap gap-4">
                <button class="text-ios-blue" @click="date = selected.next?.appointment ? selected.next.date ?? '' : ''; editing = 'appointment'">填写或更改预约日</button>
                <RouterLink class="text-ios-blue" :to="{ name: 'record-vaccination', query: { plan: selected.id, from: selected.id } }">记录接种</RouterLink>
              </div>
              <template v-if="selected.next.date && !selected.paused">
                <p v-for="note in selected.next.notifications" :key="note.daysBefore" class="text-ios-secondary">前 {{ note.daysBefore }} 天微信提醒 · {{ note.templateId ? VACCINATION_SUBSCRIPTION_TEXT[note.status] : '待配置' }}</p>
                <p v-if="selected.next.notifications.some((note) => note.templateId)" class="text-ios-secondary">可在微信小程序订阅。</p>
              </template>
            </div>
          </section>
          <section class="divide-y divide-ios-separator/60 rounded-3xl bg-ios-card px-4 shadow-card">
            <div v-for="dose in selected.doses" :key="dose.id" class="py-3 text-sm">
              <div class="flex flex-wrap justify-between gap-2">
                <span class="font-semibold">{{ vaccinationDoseLabel(dose.number, dose.oral) }} · {{ dose.administeredAt ? '已接种' : '未接种' }}</span>
                <RouterLink v-if="dose.administeredAt" :to="{ name: 'record-vaccination', query: { dose: dose.id, from: selected.id } }" class="text-ios-blue">更正时间</RouterLink>
              </div>
              <p v-if="dose.administeredAt" class="mt-1">{{ fmtDate(dose.administeredAt) }} {{ fmtTime(dose.administeredAt) }}</p>
              <p v-if="dose.label" class="mt-1 text-ios-secondary">{{ dose.label }}{{ dose.interval ? ' · ' + dose.interval : '' }}</p>
            </div>
          </section>
          <div class="flex flex-wrap justify-between gap-3 px-1 text-sm">
            <a v-if="selected.source" :href="selected.source" target="_blank" rel="noopener noreferrer" class="text-ios-blue">程序来源 · {{ selected.version }}</a>
            <button v-if="selected.completed" class="text-ios-pink" :disabled="busy" @click="undo(selected)">撤销最近一剂</button>
          </div>
        </template>
        <template v-else>
          <input v-model="query" type="search" placeholder="搜索疫苗" aria-label="搜索疫苗" class="w-full rounded-2xl bg-ios-card p-3" />
          <section class="divide-y divide-ios-separator/60 rounded-3xl bg-ios-card shadow-card">
            <RouterLink v-for="plan in matching" :key="plan.id" :to="{ query: { id: plan.id } }" class="flex items-center justify-between gap-3 px-4 py-4">
              <div>
                <p class="text-sm font-semibold">{{ plan.name }}</p>
                <p v-if="plan.next" class="mt-1 text-xs text-ios-secondary">{{ plan.next.date ? vaccinationDoseLabel(plan.next.number, plan.doses[plan.next.number - 1].oral) + ' · ' + plan.next.date : '待填写日期' }}{{ plan.paused ? ' · 提醒已暂停' : '' }}</p>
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
      <ManagementEditor :open="!!editing" :title="editing === 'add' ? '添加疫苗' : '门诊预约日'" :busy="busy" :save-disabled="editing === 'add' && !templateKey" @cancel="closeEditor" @save="save">
        <template v-if="editing === 'add'">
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
