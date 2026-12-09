<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import AppHeader from '@/components/AppHeader.vue';
import BottomAddBar from '@/components/BottomAddBar.vue';
import ManagementEditor from '@/components/ManagementEditor.vue';
import DateTimePicker from '@/components/form/DateTimePicker.vue';
import AppInput from '@/design-system/AppInput.vue';
import AppPullToRefresh from '@/design-system/AppPullToRefresh.vue';
import AppToggle from '@/design-system/AppToggle.vue';
import { useAppDialog } from '@/design-system/dialog';
import { useAppFeedback } from '@/design-system/feedback';
import { openedItemsApi, shelfLifeUnits, type OpenedItem, type ShelfLifeUnit } from '@/api/opened-items';
import { fmtDateTime } from '@/utils/format';

const message = useAppFeedback();
const dialog = useAppDialog();
const items = ref<OpenedItem[]>([]);
const query = ref<string | null>('');
const onlyUnexpired = ref(false);
const loading = ref(false);
let loadRevision = 0;
const failed = ref(false);
const busy = ref(false);
const formOpen = ref(false);
const editing = ref<OpenedItem | null>(null);
const name = ref<string | null>('');
const openedAt = ref<number | null>(null);
const life = ref<string | null>('');
const unit = ref<ShelfLifeUnit>('day');
const now = ref(Date.now());
let clock: ReturnType<typeof setInterval> | undefined;

const notificationLabels: Record<string, string> = {
  PENDING: '已订阅', RETRYING: '稍后自动重试', SENDING: '正在发送', SENT: '已发送提醒', FAILED: '提醒发送失败', UNKNOWN: '发送结果待确认',
};
const overdue = (item: OpenedItem) => Date.parse(item.expiresAt) <= now.value;
const visibleItems = computed(() => {
  const term = query.value?.trim().toLowerCase() ?? '';
  return items.value.filter(item => (!onlyUnexpired.value || !overdue(item)) && item.name.toLowerCase().includes(term));
});

async function load() {
  const revision = ++loadRevision;
  loading.value = true;
  failed.value = false;
  try {
    const response = await openedItemsApi.list();
    if (revision !== loadRevision) return;
    items.value = response.items;
    now.value = Date.now();
  } catch {
    if (revision === loadRevision) failed.value = true;
  } finally {
    if (revision === loadRevision) loading.value = false;
  }
}
function open(item: OpenedItem | null = null) {
  if (busy.value) return;
  editing.value = item;
  name.value = item?.name ?? '';
  openedAt.value = item ? Date.parse(item.openedAt) : Date.now();
  life.value = item ? String(item.shelfLife) : '';
  unit.value = item?.unit ?? 'day';
  formOpen.value = true;
}
async function save() {
  if (busy.value || !formOpen.value) return;
  const value = name.value?.trim();
  if (!value) return message.warning('请输入物品名称');
  const time = openedAt.value;
  if (time === null || !Number.isFinite(time) || time > Date.now()) return message.warning('请选择有效的开封时间');
  const shelfLife = Number(life.value);
  if (!Number.isInteger(shelfLife) || shelfLife < 1 || shelfLife > (unit.value === 'month' ? 1200 : 87660)) {
    return message.warning('请输入有效的保质期限');
  }
  busy.value = true;
  try {
    await openedItemsApi.save({ name: value, openedAt: new Date(time).toISOString(), shelfLife, unit: unit.value }, editing.value?.id);
    formOpen.value = false;
    await load();
    message.success('物品已保存');
  } catch {
    // 请求层已提示错误，保留表单以便重试。
  } finally {
    busy.value = false;
  }
}
async function remove(item: OpenedItem) {
  if (busy.value) return;
  busy.value = true;
  try {
    if (!await dialog.confirm({ title: '移除物品', content: `确定移除「${item.name}」并停止到期提醒吗？`, positiveText: '移除', negativeText: '取消' })) return;
    await openedItemsApi.remove(item.id);
    await load();
  } catch {
    // 请求层已提示错误。
  } finally {
    busy.value = false;
  }
}
onMounted(() => {
  void load();
  clock = setInterval(() => { now.value = Date.now(); }, 60000);
});
onUnmounted(() => clearInterval(clock));
</script>

<template>
  <AppPullToRefresh @refresh="load">
    <div>
      <AppHeader title="开封物品" show-back />
      <div class="mt-4 space-y-3 px-5">
        <AppInput v-model:value="query" clearable placeholder="搜索物品" />
        <div class="flex items-center justify-between px-2 text-sm text-ios-secondary">
          <span>仅显示未到期</span>
          <AppToggle v-model:value="onlyUnexpired" aria-label="仅显示未到期" />
        </div>
        <p v-if="loading" class="py-8 text-center text-ios-secondary">加载中…</p>
        <button v-else-if="failed" type="button" class="w-full py-8 text-ios-blue" @click="load">加载失败，点击重试</button>
        <p v-else-if="!visibleItems.length" class="py-8 text-center text-ios-secondary">{{ query || onlyUnexpired ? '没有符合条件的物品' : '还没有开封物品' }}</p>
        <ul v-else class="divide-y divide-ios-separator/60 rounded-3xl bg-ios-card shadow-card">
          <li v-for="item in visibleItems" :key="item.id" class="flex items-center gap-3 px-4 py-3.5">
            <button type="button" class="flex min-w-0 flex-1 items-center gap-3 text-left" :disabled="busy" @click="open(item)">
              <span class="text-xl" aria-hidden="true">📦</span>
              <span class="min-w-0">
                <span class="block break-words text-sm font-semibold text-ios-label">{{ item.name }}</span>
                <span class="block text-xs text-ios-secondary">
                  <span :class="overdue(item) ? 'text-ios-pink' : ''">{{ overdue(item) ? '已到期' : '使用中' }}</span> · {{ fmtDateTime(item.expiresAt) }} 到期
                </span>
                <span class="block text-xs text-ios-secondary">{{ fmtDateTime(item.openedAt) }} 开封 · 有效 {{ item.shelfLife }}{{ shelfLifeUnits[item.unit] }}</span>
                <span v-if="notificationLabels[item.notification]" class="block text-xs text-ios-secondary">{{ notificationLabels[item.notification] }}</span>
              </span>
            </button>
            <button type="button" class="shrink-0 text-xs text-ios-blue" :disabled="busy" @click="open(item)">编辑</button>
            <button type="button" class="shrink-0 text-xs text-ios-pink" :disabled="busy" @click="remove(item)">移除</button>
          </li>
        </ul>
        <p v-if="items.length" class="px-2 text-xs text-ios-secondary">微信到期提醒可在小程序中订阅。</p>
      </div>
      <BottomAddBar label="添加物品" :disabled="busy" @add="open()" />
      <ManagementEditor :open="formOpen" :title="editing ? '编辑物品' : '添加物品'" :busy="busy" @cancel="formOpen = false" @save="save">
        <AppInput v-model:value="name" maxlength="60" placeholder="输入物品名称" />
        <div class="space-y-1">
          <p class="text-sm font-medium text-ios-secondary">开封时间</p>
          <DateTimePicker v-model="openedAt" />
        </div>
        <div class="space-y-1">
          <p class="text-sm font-medium text-ios-secondary">开封后保质期限</p>
          <div class="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-2">
            <AppInput v-model:value="life" type="number" min="1" step="1" placeholder="按包装标注填写" />
            <select v-model="unit" aria-label="保质期限单位" class="rounded-xl bg-ios-card px-3 text-ios-label">
              <option v-for="(label, value) in shelfLifeUnits" :key="value" :value="value">{{ label }}</option>
            </select>
          </div>
        </div>
      </ManagementEditor>
    </div>
  </AppPullToRefresh>
</template>
