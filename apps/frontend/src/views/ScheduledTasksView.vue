<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { FoodVo, SupplementConfigVo } from '@baby-record/shared';
import AppHeader from '@/components/AppHeader.vue';
import BottomAddBar from '@/components/BottomAddBar.vue';
import ManagementEditor from '@/components/ManagementEditor.vue';
import AppInput from '@/design-system/AppInput.vue';
import AppPullToRefresh from '@/design-system/AppPullToRefresh.vue';
import AppSheet from '@/design-system/AppSheet.vue';
import AppToggle from '@/design-system/AppToggle.vue';
import { useAppFeedback } from '@/design-system/feedback';
import { foodApi } from '@/api/food';
import { supplementConfigApi } from '@/api/supplement-config';
import { scheduledTasksApi, taskKinds, type ScheduledTask, type TaskInput, type TaskKind, type TaskRun } from '@/api/scheduled-tasks';
import { fmtDateTime } from '@/utils/format';

const message = useAppFeedback();
const tasks = ref<ScheduledTask[]>([]);
const query = ref<string | null>('');
const onlyActive = ref(false);
const loading = ref(false);
let loadRevision = 0;
const failed = ref(false);
const busy = ref(false);
const formOpen = ref(false);
const editing = ref<ScheduledTask | null>(null);
const kind = ref<TaskKind>('SUPPLEMENT');
const time = ref('12:00');
const amount = ref<string | null>('');
const unit = ref<string | null>('');
const remark = ref<string | null>('');
const supplementId = ref<number | null>(null);
const foodIds = ref<number[]>([]);
const supplements = ref<SupplementConfigVo[]>([]);
const foods = ref<FoodVo[]>([]);
const loadingOptions = ref(false);
const optionsFailed = ref(false);
const picking = ref(false);
const draftIds = ref<number[]>([]);
const detail = ref<ScheduledTask | null>(null);
const runs = ref<TaskRun[]>([]);
const page = ref(0);
const more = ref(false);
const loadingRuns = ref(false);
const runsFailed = ref(false);
let optionRevision = 0;
let detailRevision = 0;

const visibleTasks = computed(() => {
  const term = query.value?.trim().toLowerCase() ?? '';
  return tasks.value.filter(task => (!onlyActive.value || task.active)
    && [task.label, taskKinds[task.kind], task.time, task.babyName, task.creatorName].some(value => value.toLowerCase().includes(term)));
});
const isSupplement = computed(() => kind.value === 'SUPPLEMENT');
const selectedChoices = computed(() => isSupplement.value
  ? supplements.value.filter(item => item.id === supplementId.value)
  : foods.value.filter(item => foodIds.value.includes(item.id)));
const choices = computed(() => (isSupplement.value ? supplements.value : foods.value)
  .filter(item => item.isActive || selectedChoices.value.some(selected => selected.id === item.id)));
const runLabels = { SUCCEEDED: '执行成功', FAILED: '执行失败', SKIPPED: '已跳过' };

async function load() {
  const revision = ++loadRevision;
  loading.value = true;
  failed.value = false;
  try {
    const response = await scheduledTasksApi.list();
    if (revision === loadRevision) tasks.value = response;
  } catch {
    if (revision === loadRevision) failed.value = true;
  } finally {
    if (revision === loadRevision) loading.value = false;
  }
}
async function loadOptions() {
  const revision = ++optionRevision;
  loadingOptions.value = true;
  optionsFailed.value = false;
  try {
    const [availableSupplements, availableFoods] = await Promise.all([
      supplementConfigApi.list(Boolean(editing.value)), foodApi.list(Boolean(editing.value)),
    ]);
    if (revision !== optionRevision) return;
    supplements.value = availableSupplements;
    foods.value = availableFoods;
  } catch {
    if (revision === optionRevision) optionsFailed.value = true;
  } finally {
    if (revision === optionRevision) loadingOptions.value = false;
  }
}
function openEditor(task: ScheduledTask | null = null) {
  if (busy.value || (task && !task.canManage)) return;
  editing.value = task;
  kind.value = task?.kind ?? 'SUPPLEMENT';
  time.value = task?.time ?? '12:00';
  amount.value = task?.amount ?? '';
  unit.value = task?.unit ?? '';
  remark.value = task?.remark ?? '';
  supplementId.value = task?.supplementConfigId ?? null;
  foodIds.value = [...(task?.foodIds ?? [])];
  supplements.value = [];
  foods.value = [];
  picking.value = false;
  formOpen.value = true;
  void loadOptions();
}
function closeEditor() {
  optionRevision++;
  picking.value = false;
  formOpen.value = false;
}
function startPicking() {
  draftIds.value = selectedChoices.value.map(item => item.id);
  picking.value = true;
}
function choose(id: number) {
  if (isSupplement.value) draftIds.value = [id];
  else draftIds.value = draftIds.value.includes(id) ? draftIds.value.filter(value => value !== id) : [...draftIds.value, id];
}
function confirmChoices() {
  if (isSupplement.value) {
    const selected = supplements.value.find(item => item.id === draftIds.value[0]);
    if (selected && selected.id !== supplementId.value) {
      supplementId.value = selected.id;
      amount.value = selected.defaultAmount ?? '';
      unit.value = selected.defaultUnit ?? '';
    }
  } else foodIds.value = [...draftIds.value];
  picking.value = false;
}
async function save() {
  if (busy.value || !formOpen.value || loadingOptions.value || optionsFailed.value) return;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time.value)) return message.warning('请选择每日执行时间');
  if (isSupplement.value ? supplementId.value === null : !foodIds.value.length) {
    return message.warning(isSupplement.value ? '请选择补剂' : '请选择至少一种辅食');
  }
  if (selectedChoices.value.length !== (isSupplement.value ? 1 : foodIds.value.length)
    || selectedChoices.value.some(item => !item.isActive)) {
    return message.warning('所选配置已停用，请重新选择后保存');
  }
  const common = { time: time.value, remark: remark.value?.trim() ?? '' };
  const data: TaskInput = kind.value === 'SUPPLEMENT'
    ? { ...common, kind: kind.value, supplementConfigId: selectedChoices.value[0].id, amount: amount.value?.trim() ?? '', unit: unit.value?.trim() ?? '' }
    : { ...common, kind: kind.value, foodIds: [...foodIds.value] };
  busy.value = true;
  try {
    await scheduledTasksApi.save(data, editing.value?.id);
    closeEditor();
    await load();
    message.success('任务已保存');
  } catch {
    // 请求层已提示错误，保留表单以便重试。
  } finally {
    busy.value = false;
  }
}
function openDetail(task: ScheduledTask) {
  detailRevision++;
  detail.value = task;
  runs.value = [];
  page.value = 0;
  more.value = true;
  loadingRuns.value = false;
  void loadRuns();
}
async function loadRuns() {
  const task = detail.value;
  if (!task || loadingRuns.value || !more.value) return;
  const revision = detailRevision;
  loadingRuns.value = true;
  runsFailed.value = false;
  try {
    const result = await scheduledTasksApi.runs(task.id, page.value + 1);
    if (revision !== detailRevision) return;
    runs.value = [...runs.value, ...result.list];
    page.value = result.page;
    more.value = result.page * result.pageSize < result.total;
  } catch {
    if (revision === detailRevision) runsFailed.value = true;
  } finally {
    if (revision === detailRevision) loadingRuns.value = false;
  }
}
function closeDetail() {
  detailRevision++;
  detail.value = null;
}
async function toggleTask() {
  const task = detail.value;
  if (!task?.canManage || busy.value) return;
  busy.value = true;
  try {
    const updated = await scheduledTasksApi.setActive(task.id, !task.active);
    if (detail.value?.id === task.id) detail.value = updated;
    await load();
  } catch {
    // 请求层已提示错误。
  } finally {
    busy.value = false;
  }
}
function selectTask(task: ScheduledTask) {
  if (task.canManage) openEditor(task);
  else openDetail(task);
}
onMounted(load);
</script>

<template>
  <AppPullToRefresh @refresh="load">
    <div>
      <AppHeader title="定时任务" show-back />
      <div class="mt-4 space-y-3 px-5">
        <AppInput v-model:value="query" clearable placeholder="搜索任务" />
        <div class="flex items-center justify-between px-2 text-sm text-ios-secondary">
          <span>仅显示启用项</span>
          <AppToggle v-model:value="onlyActive" aria-label="仅显示启用项" />
        </div>
        <p v-if="loading" class="py-8 text-center text-ios-secondary">加载中…</p>
        <button v-else-if="failed" type="button" class="w-full py-8 text-ios-blue" @click="load">加载失败，点击重试</button>
        <p v-else-if="!visibleTasks.length" class="py-8 text-center text-ios-secondary">{{ query || onlyActive ? '没有符合条件的任务' : '还没有定时任务' }}</p>
        <ul v-else class="divide-y divide-ios-separator/60 rounded-3xl bg-ios-card shadow-card">
          <li v-for="task in visibleTasks" :key="task.id" class="flex items-center gap-3 px-4 py-3.5">
            <button type="button" class="flex min-w-0 flex-1 items-center gap-3 text-left" @click="selectTask(task)">
              <span class="text-xl" aria-hidden="true">{{ task.kind === 'SUPPLEMENT' ? '💊' : '🥣' }}</span>
              <span class="min-w-0">
                <span class="block break-words text-sm font-semibold text-ios-label">{{ task.label }}{{ task.amount ? ` · ${task.amount}${task.unit || ''}` : '' }}</span>
                <span class="block text-xs text-ios-secondary">{{ taskKinds[task.kind] }} · 每天 {{ task.time }} · {{ task.active ? '启用中' : '已暂停' }}</span>
                <span class="block text-xs text-ios-secondary">{{ task.babyName }} · 创建人 {{ task.creatorName }}</span>
              </span>
            </button>
            <button v-if="task.canManage" type="button" class="shrink-0 text-xs text-ios-blue" :disabled="busy" @click="openEditor(task)">编辑</button>
            <button type="button" class="shrink-0 text-xs text-ios-blue" @click="openDetail(task)">详情</button>
          </li>
        </ul>
      </div>
      <BottomAddBar label="添加任务" :disabled="busy" @add="openEditor()" />
      <ManagementEditor :open="formOpen" :title="picking ? '' : editing ? '编辑任务' : '添加任务'" :busy="busy" :save-disabled="loadingOptions || optionsFailed" @cancel="closeEditor" @save="save">
        <template v-if="picking" #selection>
          <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-ios-separator px-5 pb-3">
            <button type="button" class="justify-self-start text-ios-blue" @click="picking = false">取消</button>
            <h2 class="whitespace-nowrap font-semibold text-ios-label">{{ isSupplement ? '选择补剂' : '选择辅食' }}</h2>
            <button type="button" class="justify-self-end text-ios-blue" @click="confirmChoices">确定</button>
          </div>
          <button v-for="item in choices" :key="item.id" type="button" class="flex w-full items-center gap-3 border-b border-ios-separator px-5 py-3 text-left text-ios-label" :aria-pressed="draftIds.includes(item.id)" @click="choose(item.id)">
            <span v-if="item.emoji" aria-hidden="true">{{ item.emoji }}</span>
            <span class="min-w-0 flex-1 break-words">{{ item.name }}{{ item.isActive ? '' : '（已停用）' }}</span>
            <span v-if="draftIds.includes(item.id)" class="text-ios-blue" aria-hidden="true">✓</span>
          </button>
        </template>
        <div class="grid grid-cols-2 gap-1 rounded-2xl bg-ios-fill p-1">
          <button type="button" class="rounded-xl py-2 text-ios-label" :class="{ 'bg-ios-card shadow-card': isSupplement }" :aria-pressed="isSupplement" @click="kind = 'SUPPLEMENT'">补剂</button>
          <button type="button" class="rounded-xl py-2 text-ios-label" :class="{ 'bg-ios-card shadow-card': !isSupplement }" :aria-pressed="!isSupplement" @click="kind = 'COMPLEMENTARY_FOOD'">辅食</button>
        </div>
        <label class="block text-sm text-ios-secondary">
          每日执行时间
          <input v-model="time" type="time" required class="mt-1 block w-full rounded-xl bg-ios-fill p-3 text-left text-ios-label" />
        </label>
        <div>
          <p class="mb-1 text-sm text-ios-secondary">{{ isSupplement ? '补剂' : '辅食（可多选）' }}</p>
          <p v-if="loadingOptions" class="text-sm text-ios-secondary">加载记录配置中…</p>
          <button v-else-if="optionsFailed" type="button" class="text-ios-blue" @click="loadOptions">加载失败，点击重试</button>
          <button v-else-if="choices.length" type="button" class="block w-full rounded-xl bg-ios-fill p-3 text-left text-ios-label" @click="startPicking">
            {{ selectedChoices.length ? selectedChoices.map(item => item.name + (item.isActive ? '' : '（已停用）')).join('、') : isSupplement ? '请选择补剂' : '请选择辅食' }}
          </button>
          <p v-else class="text-sm text-ios-secondary">{{ isSupplement ? '请先在补剂管理中启用补剂' : '请先在辅食管理中启用辅食' }}</p>
        </div>
        <div v-if="isSupplement" class="grid grid-cols-2 gap-2">
          <AppInput v-model:value="amount" maxlength="60" placeholder="剂量" />
          <AppInput v-model:value="unit" maxlength="30" placeholder="单位" />
        </div>
        <AppInput v-model:value="remark" textarea maxlength="500" placeholder="备注（选填）" />
      </ManagementEditor>
      <AppSheet :open="Boolean(detail)" title="任务详情" @close="closeDetail">
        <div v-if="detail" class="space-y-3 px-5">
          <div class="space-y-2 rounded-2xl bg-ios-card p-4 text-ios-label">
            <p class="font-semibold">{{ detail.label }}{{ detail.amount ? ` · ${detail.amount}${detail.unit || ''}` : '' }}</p>
            <p class="text-sm text-ios-secondary">每天 {{ detail.time }} · {{ detail.active ? '启用中' : '已暂停' }} · 创建人 {{ detail.creatorName }}</p>
            <p v-if="detail.remark" class="break-words text-sm">{{ detail.remark }}</p>
            <p v-if="detail.pauseReason" class="text-sm text-ios-secondary">{{ detail.pauseReason }}</p>
            <div v-if="detail.canManage" class="flex gap-4">
              <button type="button" class="text-ios-blue" :disabled="busy" @click="toggleTask">{{ detail.active ? '暂停任务' : '恢复任务' }}</button>
            </div>
          </div>
          <h3 class="font-semibold text-ios-label">执行记录</h3>
          <div v-for="run in runs" :key="run.localDate" class="rounded-2xl bg-ios-card p-3 text-sm text-ios-label">
            <p>{{ run.localDate }} {{ run.snapshot.time }} · {{ runLabels[run.result] }}</p>
            <p class="text-ios-secondary">{{ run.snapshot.label }} · 处理于 {{ fmtDateTime(run.processedAt) }}</p>
            <p v-if="run.reason" class="text-ios-secondary">{{ run.reason }}</p>
          </div>
          <p v-if="loadingRuns" class="text-sm text-ios-secondary">加载中…</p>
          <button v-else-if="runsFailed || more" type="button" class="text-ios-blue" @click="loadRuns">{{ runsFailed ? '加载失败，点击重试' : '加载更多' }}</button>
          <p v-else-if="!runs.length" class="text-sm text-ios-secondary">还没有执行记录</p>
        </div>
      </AppSheet>
    </div>
  </AppPullToRefresh>
</template>
