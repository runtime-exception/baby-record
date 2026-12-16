<script setup lang="ts">
import { computed, ref, onMounted, watch } from 'vue';
import { useAppDialog } from '@/design-system/dialog';
import { useAppFeedback } from '@/design-system/feedback';
import AppDateRangePicker from '@/design-system/AppDateRangePicker.vue';
import AppPullToRefresh from '@/design-system/AppPullToRefresh.vue';
import AppSheet from '@/design-system/AppSheet.vue';
import { useLongPress } from '@/design-system/useLongPress';
import { consumeSuppressedClick } from '@/design-system/gesture-values';
import AppHeader from '@/components/AppHeader.vue';
import EditRecordModal from '@/components/EditRecordModal.vue';
import { recordApi } from '@/api/record';
import { feedingApi } from '@/api/feeding';
import { diaperApi } from '@/api/diaper';
import { sleepApi } from '@/api/sleep';
import { supplementApi } from '@/api/supplement';
import { activityApi } from '@/api/activity';
import { temperatureApi } from '@/api/temperature';
import { foodAllergyApi } from '@/api/food-allergy';
import { vaccinationApi } from '@/api/vaccinations';
import { growthApi } from '@/api/growth';
import { useRouter } from 'vue-router';
import { useBabyStore } from '@/stores/baby';
import { useThemeStore } from '@/stores/theme';
import { fmtTime, fmtDate, minutesToText } from '@/utils/format';
import { isFutureDate } from '@/utils/date-picker';
import {
  FEEDING_TYPE_LABELS,
  DIAPER_TYPE_LABELS,
  SLEEP_TYPE_LABELS,
  USER_ROLE_LABELS,
  ALLERGY_CONCLUSION_LABELS,
  vaccinationDoseLabel,
  type DailyRecords,
} from '@baby-record/shared';
import type { TimelineEntry } from '@/types/timeline';
import { componentsForFeeding } from '@/design-system/feeding-composition';

withDefaults(defineProps<{
  title?: string;
  showBack?: boolean;
}>(), {
  title: '历史记录',
  showBack: true,
});

const babyStore = useBabyStore();
const router = useRouter();
const themeStore = useThemeStore();
const dialog = useAppDialog();
const message = useAppFeedback();

// 范围值用「当天 00:00」对齐 Naive UI 日历格子的时间戳；
// end 不用 23:59:59.999 —— 那个值会被 isFuture 判为未来，导致输入框截止日期被划删除线。
const today = new Date(); today.setHours(0, 0, 0, 0);
const startOfMonth = new Date(); startOfMonth.setDate(1); startOfMonth.setHours(0, 0, 0, 0);
const dateRange = ref<[number, number] | null>([startOfMonth.getTime(), today.getTime()]);
const selectedTypes = ref<TimelineEntry['type'][]>([]);
const pendingTypes = ref<TimelineEntry['type'][]>([]);
const filterOpen = ref(false);
const loading = ref(false);
const items = ref<TimelineEntry[]>([]);
const editingEntry = ref<TimelineEntry | null>(null);
const detailEntry = ref<TimelineEntry | null>(null);
const contextEntry = ref<TimelineEntry | null>(null);
const suppressClickAfterLongPress = ref(false);
const longPress = useLongPress<TimelineEntry>((entry) => {
  suppressClickAfterLongPress.value = true;
  contextEntry.value = entry;
});

function buildItems(d: DailyRecords): TimelineEntry[] {
  const arr: TimelineEntry[] = [];
  d.feeding.forEach((f) =>
    arr.push({
      type: 'feeding',
      raw: f,
      time: f.feedingTime,
      icon: '🍼',
      title: '喂养',
      detail:
        componentsForFeeding(f).map((item) => FEEDING_TYPE_LABELS[item]).join('＋') +
        (f.amountMl ? ` · ${f.amountMl}ml` : '') +
        (f.foods.length ? ` · ${f.foods.map((food) => food.name).join('、')}` : '') +
        (f.remark ? ` · ${f.remark}` : ''),
      colorClass: 'bg-ios-orange',
    }),
  );
  d.diaper.forEach((x) =>
    arr.push({
      type: 'diaper',
      raw: x,
      time: x.changeTime,
      icon: '🧷',
      title: '换纸尿裤',
      detail: DIAPER_TYPE_LABELS[x.type] + (x.remark ? ` · ${x.remark}` : ''),
      colorClass: 'bg-ios-blue',
    }),
  );
  d.sleep.forEach((s) =>
    arr.push({
      type: 'sleep',
      raw: s,
      time: s.startTime,
      icon: '😴',
      title: '睡眠',
      detail:
        SLEEP_TYPE_LABELS[s.sleepType] +
        ' · ' +
        ((s.ongoing ?? s.endTime === null) ? '睡眠中' : minutesToText(s.durationMinutes ?? 0)),
      colorClass: 'bg-ios-purple',
    }),
  );
  d.supplement.forEach((s) =>
    arr.push({
      type: 'supplement',
      raw: s,
      time: s.takeTime,
      icon: '💊',
      title: '补剂',
      detail: s.name + (s.amount ? ` · ${s.amount}${s.unit || ''}` : ''),
      colorClass: 'bg-ios-green',
    }),
  );
  d.activity.forEach((a) =>
    arr.push({
      type: 'activity',
      raw: a,
      time: a.eventTime,
      icon: '✨',
      title: a.eventType,
      detail: [a.exerciseTypes?.join('、'), a.amount ? `${a.amount}${a.unit || ''}` : '', a.description].filter(Boolean).join(' · '),
      colorClass: 'bg-ios-teal',
    }),
  );
  d.temperature.forEach((t) =>
    arr.push({
      type: 'temperature', raw: t, time: t.measureTime, icon: '🌡️', title: '体温',
      detail: `${t.temperature.toFixed(1)}℃${t.remark ? ` · ${t.remark}` : ''}`, colorClass: 'bg-ios-pink',
    }),
  );
  d.foodAllergy.forEach((record) =>
    arr.push({
      type: 'foodAllergy',
      raw: record,
      time: record.exposureTime,
      icon: '🔎',
      title: '辅食排敏',
      detail: `${record.food.name} · ${ALLERGY_CONCLUSION_LABELS[record.finalConclusion]}${record.positiveSymptoms.length ? ` · ${record.positiveSymptoms.join('、')}` : ''}`,
      colorClass: record.finalConclusion === 'ALLERGIC' ? 'bg-ios-pink' : record.finalConclusion === 'POSSIBLE' ? 'bg-ios-orange' : 'bg-ios-green',
    }),
  );
  for (const growth of d.growth ?? []) {
    arr.push({
      type: 'growth', raw: growth, time: growth.measureTime, icon: '📏', title: '成长测量',
      detail: [
        growth.height != null ? `身高 ${growth.height} cm` : '',
        growth.weight != null ? `体重 ${growth.weight} kg` : '',
        growth.headCircumference != null ? `头围 ${growth.headCircumference} cm` : '',
        growth.remark,
      ].filter(Boolean).join(' · '),
      colorClass: 'bg-ios-blue',
    });
  }
  for (const record of d.vaccination ?? []) {
    arr.push({ type: 'vaccination', raw: record, time: record.administeredAt, icon: '💉',
      title: '疫苗接种', detail: record.name + ' · ' + vaccinationDoseLabel(record.number, record.oral), colorClass: 'bg-ios-blue' });
  }
  return arr.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
}

async function load() {
  const baby = babyStore.currentBaby;
  if (!baby) return;
  loading.value = true;
  try {
    if (!dateRange.value) { items.value = []; return; }
    const data = await recordApi.range(baby.id, fmtDate(dateRange.value[0]), fmtDate(dateRange.value[1]));
    items.value = buildItems(data);
  } finally {
    loading.value = false;
  }
}

async function removeEntry(e: TimelineEntry) {
  const r = e.raw as { id: number };
  const confirmed = await dialog.confirm({
    title: '删除记录',
    content: `确定删除这条「${e.title}」记录吗？`,
    positiveText: '删除',
    negativeText: '取消',
  });
  if (!confirmed) return;

  try {
    if (e.type === 'feeding') await feedingApi.remove(r.id);
    else if (e.type === 'diaper') await diaperApi.remove(r.id);
    else if (e.type === 'sleep') await sleepApi.remove(r.id);
    else if (e.type === 'supplement') await supplementApi.remove(r.id);
    else if (e.type === 'activity') await activityApi.remove(r.id);
    else if (e.type === 'temperature') await temperatureApi.remove(r.id);
    else if (e.type === 'foodAllergy') await foodAllergyApi.remove(r.id);
    else if (e.type === 'vaccination') await vaccinationApi.remove(r.id);
    else if (e.type === 'growth') await growthApi.remove(r.id);
    message.success('已删除');
    load();
  } catch {
    // 错误已由拦截器提示
  }
}

function removeEditingEntry() {
  if (!editingEntry.value) return;
  const entry = editingEntry.value;
  editingEntry.value = null;
  removeEntry(entry);
}

function editEntry(entry: TimelineEntry) {
  if (entry.type === 'foodAllergy') router.push(`/record/food-allergy/${entry.raw.id}`);
  else if (entry.type === 'vaccination') router.push({ name: 'record-vaccination', query: { dose: entry.raw.id } });
  else editingEntry.value = entry;
}

function openContextMenu(entry: TimelineEntry) {
  suppressClickAfterLongPress.value = true;
  contextEntry.value = entry;
}

function handleItemClick(entry: TimelineEntry) {
  if (consumeSuppressedClick(suppressClickAfterLongPress)) return;
  detailEntry.value = entry;
}

const filteredItems = computed(() => selectedTypes.value.length
  ? items.value.filter((item) => selectedTypes.value.includes(item.type))
  : items.value);
function startsDay(item: TimelineEntry, index: number): boolean {
  return index === 0 || fmtDate(item.time) !== fmtDate(filteredItems.value[index - 1].time);
}

function openFilters() {
  pendingTypes.value = [...selectedTypes.value];
  filterOpen.value = true;
}

function toggleType(type: TimelineEntry['type']) {
  pendingTypes.value = pendingTypes.value.includes(type)
    ? pendingTypes.value.filter((value) => value !== type)
    : [...pendingTypes.value, type];
}

function applyFilters() {
  selectedTypes.value = [...pendingTypes.value];
  filterOpen.value = false;
}

function fmtTimelineDate(time: string): string {
  const date = new Date(time);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function creatorName(item: TimelineEntry): string {
  return item.raw.creator?.name || '未知用户';
}
function creatorRole(item: TimelineEntry): string {
  return item.raw.creator ? USER_ROLE_LABELS[item.raw.creator.role] : '未知用户';
}
const typeOptions: { icon: string; label: string; value: TimelineEntry['type'] }[] = [
  { icon: '🍼', label: '喂养', value: 'feeding' }, { icon: '🧷', label: '纸尿裤', value: 'diaper' },
  { icon: '😴', label: '睡眠', value: 'sleep' }, { icon: '💊', label: '补剂', value: 'supplement' },
  { icon: '🤸', label: '活动', value: 'activity' }, { icon: '🌡️', label: '体温', value: 'temperature' },
  { icon: '🔎', label: '辅食排敏', value: 'foodAllergy' }, { icon: '📏', label: '成长', value: 'growth' }, { icon: '💉', label: '疫苗接种', value: 'vaccination' },
];
onMounted(load);
watch(dateRange, load, { deep: true });
</script>

<template>
  <AppPullToRefresh @refresh="load">
  <div>
    <AppHeader :title="title" :show-back="showBack" />

    <div class="px-5 mt-4">
      <div class="bg-ios-card rounded-3xl p-4 shadow-card">
        <p class="text-sm font-medium text-ios-secondary mb-2">时间范围</p>
        <AppDateRangePicker v-model:value="dateRange" :is-date-disabled="isFutureDate" />
        <div class="mt-3 grid grid-cols-2 gap-2">
          <button type="button" class="rounded-xl py-2 text-sm" :class="selectedTypes.length ? 'bg-ios-fill text-ios-secondary' : 'bg-ios-blue text-white'" :aria-pressed="!selectedTypes.length" @click="selectedTypes = []">全部</button>
          <button type="button" class="rounded-xl py-2 text-sm" :class="selectedTypes.length ? 'bg-ios-blue text-white' : 'bg-ios-fill text-ios-secondary'" aria-haspopup="dialog" @click="openFilters">筛选{{ selectedTypes.length ? `（${selectedTypes.length}）` : '' }}</button>
        </div>
      </div>
    </div>

    <div class="px-5 mt-4">
      <div v-if="loading" class="text-center py-12 text-ios-secondary text-sm">加载中…</div>

      <div v-else-if="!filteredItems.length" class="flex flex-col items-center py-16 text-center">
        <div class="text-4xl mb-2">📭</div>
        <p class="text-sm text-ios-secondary">{{ selectedTypes.length ? '没有符合筛选条件的记录' : '暂无记录' }}</p>
      </div>

      <TransitionGroup v-else name="list" tag="div" class="relative pb-4">
        <div v-for="(it, i) in filteredItems" :key="it.type + '-' + it.raw.id" class="flex gap-3">
          <div class="flex flex-col items-center w-12 shrink-0 pt-1">
            <span
              v-if="startsDay(it, i)"
              class="mb-1 rounded-lg bg-ios-card px-1.5 py-1 text-[10px] font-bold text-ios-label num-display shadow-card whitespace-nowrap"
            >
              {{ fmtTimelineDate(it.time) }}
            </span>
            <span class="text-xs text-ios-secondary num-display">{{ fmtTime(it.time) }}</span>
            <span class="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0" :class="it.colorClass"></span>
            <span v-if="i < filteredItems.length - 1" class="flex-1 w-px bg-ios-separator mt-1 mb-1"></span>
          </div>
          <div
            class="flex-1 bg-ios-card rounded-2xl p-3.5 shadow-card mb-3 animate-slide-up text-left cursor-pointer"
            role="button"
            tabindex="0"
            @click="handleItemClick(it)"
            @keydown.enter="handleItemClick(it)"
            @pointerdown="longPress.start(it, $event)"
            @pointermove="longPress.move"
            @pointerup="longPress.end"
            @pointercancel="longPress.end"
            @contextmenu.prevent="openContextMenu(it)"
          >
            <div class="flex items-center gap-2">
              <span class="text-lg">{{ it.icon }}</span>
              <span class="text-sm font-semibold text-ios-label flex-1">{{ it.title }}</span>
              <button class="text-xs text-ios-secondary px-1.5 active:opacity-60" @click.stop="editEntry(it)">
                编辑
              </button>
              <button class="text-xs text-ios-pink px-1.5 active:opacity-60" @click.stop="removeEntry(it)">
                删除
              </button>
            </div>
            <p class="text-xs text-ios-secondary mt-1">
              <template v-if="it.detail">{{ it.detail }} · </template>{{ creatorRole(it) }}（添加）
            </p>
          </div>
        </div>
      </TransitionGroup>
    </div>

    <slot />
    <AppSheet :open="filterOpen" title="筛选记录" @close="filterOpen = false">
      <div class="space-y-4 px-5">
        <div class="grid grid-cols-3 gap-2">
          <button v-for="option in typeOptions" :key="option.value" type="button" class="rounded-2xl px-1 py-3 text-sm font-semibold" :class="pendingTypes.includes(option.value) ? 'bg-ios-blue text-white' : 'bg-ios-fill text-ios-label'" :aria-pressed="pendingTypes.includes(option.value)" @click="toggleType(option.value)">
            <span class="mb-1 block text-xl" aria-hidden="true">{{ option.icon }}</span>{{ option.label }}
          </button>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <button type="button" class="rounded-2xl bg-ios-fill py-3 text-ios-label" @click="filterOpen = false">取消</button>
          <button type="button" class="rounded-2xl bg-ios-blue py-3 font-semibold text-white" @click="applyFilters">确定</button>
        </div>
      </div>
    </AppSheet>
    <EditRecordModal :entry="editingEntry" @close="editingEntry = null" @saved="editingEntry = null; load()" @remove="removeEditingEntry" />
    <AppSheet
      :open="Boolean(detailEntry)"
      panel-class="bg-ios-bg rounded-t-3xl p-5 max-h-[85vh] overflow-y-auto no-scrollbar safe-bottom"
      @close="detailEntry = null"
    >
        <section v-if="detailEntry" class="relative w-full">
          <div class="flex items-center gap-3 mb-4"><span class="text-2xl">{{ detailEntry.icon }}</span><h2 class="text-lg font-bold text-ios-label flex-1">{{ detailEntry.title }}详情</h2><button class="text-sm text-ios-secondary" @click="detailEntry = null">关闭</button></div>
          <div class="bg-ios-card rounded-2xl p-4 space-y-3 text-sm">
            <div class="flex justify-between gap-4"><span class="text-ios-secondary">记录时间</span><span class="text-ios-label">{{ new Date(detailEntry.time).toLocaleString('zh-CN', { hour12: false }) }}</span></div>
            <div class="flex justify-between gap-4"><span class="text-ios-secondary">完整内容</span><span class="text-ios-label text-right">{{ detailEntry.detail || '—' }}</span></div>
            <div class="flex justify-between gap-4"><span class="text-ios-secondary">添加人</span><span class="text-ios-label">{{ creatorName(detailEntry) }} · {{ creatorRole(detailEntry) }}</span></div>
            <div v-if="detailEntry.raw.createdTime" class="flex justify-between gap-4"><span class="text-ios-secondary">创建时间</span><span class="text-ios-label">{{ new Date(detailEntry.raw.createdTime).toLocaleString('zh-CN', { hour12: false }) }}</span></div>
            <div class="flex justify-between gap-4"><span class="text-ios-secondary">更新时间</span><span class="text-ios-label">{{ detailEntry.raw.updatedTime ? new Date(detailEntry.raw.updatedTime).toLocaleString('zh-CN', { hour12: false }) : '未修改' }}</span></div>
          </div>
          <button class="w-full mt-4 rounded-2xl bg-ios-blue text-white font-semibold" :class="themeStore.seniorMode ? 'min-h-16 text-xl' : 'py-3.5'" @click="editEntry(detailEntry); detailEntry = null">修改记录</button>
        </section>
    </AppSheet>

    <AppSheet
      :open="Boolean(contextEntry)"
      title="记录操作"
      panel-class="bg-ios-bg rounded-t-3xl p-5 max-h-[70vh] overflow-y-auto no-scrollbar safe-bottom"
      @close="contextEntry = null"
    >
      <div v-if="contextEntry" class="space-y-3">
        <button
          type="button"
          class="w-full rounded-2xl bg-ios-card py-3.5 font-semibold text-ios-blue shadow-card"
          @click="editEntry(contextEntry); contextEntry = null"
        >
          编辑记录
        </button>
        <button
          type="button"
          class="w-full rounded-2xl bg-ios-card py-3.5 font-semibold text-ios-pink shadow-card"
          @click="removeEntry(contextEntry); contextEntry = null"
        >
          删除记录
        </button>
        <button
          type="button"
          class="w-full rounded-2xl bg-ios-fill/60 py-3.5 font-semibold text-ios-label"
          @click="contextEntry = null"
        >
          取消
        </button>
      </div>
    </AppSheet>
  </div>
  </AppPullToRefresh>
</template>
