<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useAppFeedback } from '@/design-system/feedback';
import ManagementEditor from '@/components/ManagementEditor.vue';
import BottomAddBar from '@/components/BottomAddBar.vue';
import AppInput from '@/design-system/AppInput.vue';
import AppPullToRefresh from '@/design-system/AppPullToRefresh.vue';
import AppToggle from '@/design-system/AppToggle.vue';
import AppHeader from '@/components/AppHeader.vue';

import { EXERCISE_UNITS, type ExerciseUnit } from '@baby-record/shared';
import { exerciseConfigApi } from '@/api/exercise-config';
import type { ExerciseConfigVo } from '@baby-record/shared';

const message = useAppFeedback();
const exercises = ref<ExerciseConfigVo[]>([]);
const loading = ref(false);
const failed = ref(false);
let loadRevision = 0;
const actionSubmitting = ref(false);
const query = ref<string | null>('');
const onlyActive = ref(false);
const formOpen = ref(false);
const editing = ref<ExerciseConfigVo | null>(null);
const name = ref<string | null>('');
const emoji = ref<string | null>(null);
const amount = ref<string | null>('');
const unit = ref<ExerciseUnit>('分钟');

const filteredExercises = computed(() => {
  const keyword = (query.value ?? '').trim();
  return exercises.value.filter((item) => (!onlyActive.value || item.isActive) && item.name.includes(keyword));
});

async function load() {
  const revision = ++loadRevision;
  loading.value = true;
  failed.value = false;
  try {
    const result = await exerciseConfigApi.list(true);
    if (revision === loadRevision) exercises.value = result;
  } catch {
    if (revision === loadRevision) failed.value = true;
  } finally {
    if (revision === loadRevision) loading.value = false;
  }
}

function startEdit(item: ExerciseConfigVo | null = null) {
  if (actionSubmitting.value) return;
  editing.value = item;
  name.value = item?.name ?? '';
  emoji.value = item?.emoji ?? null;
  amount.value = item?.defaultAmount ?? '1';
  unit.value = item?.defaultUnit ?? '分钟';
  formOpen.value = true;
}

async function save() {
  if (actionSubmitting.value || !formOpen.value) return;
  const value = (name.value ?? '').trim();
  if (!value) return message.warning('请输入运动名称');
  const item = editing.value;
  const payload = { name: value, emoji: emoji.value, defaultAmount: (amount.value ?? '').trim(), defaultUnit: unit.value };
  actionSubmitting.value = true;
  try {
    if (item) await exerciseConfigApi.update(item.id, payload);
    else await exerciseConfigApi.create(payload);
    formOpen.value = false;
    message.success(item ? '运动已更新' : '运动已添加');
    await load();
  } catch {
    // 请求层已提示错误，保留表单以便重试。
  } finally {
    actionSubmitting.value = false;
  }
}

async function toggle(item: ExerciseConfigVo) {
  if (actionSubmitting.value) return;
  actionSubmitting.value = true;
  try {
    if (item.isActive) await exerciseConfigApi.remove(item.id);
    else await exerciseConfigApi.update(item.id, { isActive: true });
    message.success(item.isActive ? '已停用，历史记录不受影响' : '已恢复');
    await load();
  } catch {
    // 请求层已提示错误。
  } finally {
    actionSubmitting.value = false;
  }
}

onMounted(load);
</script>

<template>
  <AppPullToRefresh @refresh="load">
    <div>
      <AppHeader title="运动管理" subtitle="家庭内所有宝宝共享" show-back />
      <div class="px-5 mt-4 space-y-3">
        <AppInput v-model:value="query" clearable placeholder="搜索运动" />
        <div class="flex items-center justify-between px-2 text-sm text-ios-secondary">
          <span>仅显示启用项</span>
          <AppToggle v-model:value="onlyActive" aria-label="仅显示启用项" />
        </div>

        <div v-if="loading" class="py-12 text-center text-sm text-ios-secondary">加载中…</div>
        <button v-else-if="failed" type="button" class="w-full py-8 text-ios-blue" @click="load">加载失败，点击重试</button>
        <section v-else class="bg-ios-card rounded-3xl shadow-card divide-y divide-ios-separator/60">
          <div v-for="item in filteredExercises" :key="item.id" class="flex items-center gap-3 px-4 py-3.5">
            <span class="text-xl">{{ item.emoji || '🤸' }}</span>
            <button type="button" class="min-w-0 flex-1 text-left" :disabled="actionSubmitting" @click="startEdit(item)">
              <p class="truncate text-sm font-semibold" :class="item.isActive ? 'text-ios-label' : 'text-ios-secondary'">{{ item.name }}</p>
              <p class="text-xs text-ios-secondary">
                {{ item.defaultAmount || item.defaultUnit ? `${item.defaultAmount || ''}${item.defaultUnit || ''}` : '未设置默认数量' }} · {{ item.isActive ? '可用于新记录' : '已停用' }}
              </p>
            </button>
            <button class="text-xs text-ios-blue disabled:opacity-50" :disabled="actionSubmitting" @click="startEdit(item)">编辑</button>
            <button class="text-xs disabled:opacity-50" :class="item.isActive ? 'text-ios-pink' : 'text-ios-green'" :disabled="actionSubmitting" @click="toggle(item)">{{ item.isActive ? '停用' : '恢复' }}</button>
          </div>
          <p v-if="!filteredExercises.length" class="py-10 text-center text-sm text-ios-secondary">没有匹配的运动</p>
        </section>
      </div>

      <BottomAddBar label="添加运动" :disabled="actionSubmitting" @add="startEdit()" />
      <ManagementEditor :open="formOpen" :title="editing ? '编辑运动' : '添加运动'" :busy="actionSubmitting" @cancel="formOpen = false" @save="save">
          <AppInput v-model:value="name" maxlength="30" placeholder="如：抬头" />
          <div class="grid grid-cols-2 items-center gap-2">
            <AppInput v-model:value="amount" maxlength="20" placeholder="默认数量" />
            <select v-model="unit" aria-label="默认单位" class="rounded-2xl bg-ios-card px-3 py-3 text-sm text-ios-label">
              <option v-for="option in EXERCISE_UNITS" :key="option">{{ option }}</option>
            </select>
          </div>
          <AppInput v-model:value="emoji" maxlength="12" placeholder="运动图标（选填）" />
      </ManagementEditor>
    </div>
  </AppPullToRefresh>
</template>
