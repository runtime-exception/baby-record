<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useAppFeedback } from '@/design-system/feedback';
import ManagementEditor from '@/components/ManagementEditor.vue';
import BottomAddBar from '@/components/BottomAddBar.vue';
import AppInput from '@/design-system/AppInput.vue';
import AppPullToRefresh from '@/design-system/AppPullToRefresh.vue';
import AppToggle from '@/design-system/AppToggle.vue';
import AppHeader from '@/components/AppHeader.vue';
import { splitFoodEmoji } from '@/design-system/food-emoji';
import FoodEmojiPicker from '@/components/form/FoodEmojiPicker.vue';
import { foodApi } from '@/api/food';
import type { FoodVo } from '@baby-record/shared';

const message = useAppFeedback();
const foods = ref<FoodVo[]>([]);
const loading = ref(false);
const failed = ref(false);
let loadRevision = 0;
const actionSubmitting = ref(false);
const query = ref<string | null>('');
const onlyActive = ref(false);
const formOpen = ref(false);
const editing = ref<FoodVo | null>(null);
const name = ref<string | null>('');
const emoji = ref<string | null>(null);

const filteredFoods = computed(() => {
  const keyword = (query.value ?? '').trim();
  return foods.value.filter((food) => (!onlyActive.value || food.isActive) && food.name.includes(keyword));
});

async function load() {
  const revision = ++loadRevision;
  loading.value = true;
  failed.value = false;
  try {
    const result = await foodApi.list(true);
    if (revision === loadRevision) foods.value = result;
  } catch {
    if (revision === loadRevision) failed.value = true;
  } finally {
    if (revision === loadRevision) loading.value = false;
  }
}

function startEdit(item: FoodVo | null = null) {
  if (actionSubmitting.value) return;
  editing.value = item;
  name.value = item?.name ?? '';
  emoji.value = item?.emoji ?? null;
  formOpen.value = true;
}

async function save() {
  if (actionSubmitting.value || !formOpen.value) return;
  const value = (name.value ?? '').trim();
  if (!value) return message.warning('请输入辅食名称');
  const item = editing.value;
  const payload = { name: value, emoji: emoji.value };
  actionSubmitting.value = true;
  try {
    if (item) await foodApi.update(item.id, payload);
    else await foodApi.create(value, emoji.value);
    formOpen.value = false;
    message.success(item ? '辅食已更新' : '辅食已添加');
    await load();
  } catch {
    // 请求层已提示错误，保留表单以便重试。
  } finally {
    actionSubmitting.value = false;
  }
}

async function toggle(item: FoodVo) {
  if (actionSubmitting.value) return;
  actionSubmitting.value = true;
  try {
    if (item.isActive) await foodApi.remove(item.id);
    else await foodApi.update(item.id, { isActive: true });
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
      <AppHeader title="辅食管理" subtitle="家庭内所有宝宝共享" show-back />
      <div class="px-5 mt-4 space-y-3">
        <AppInput v-model:value="query" clearable placeholder="搜索辅食" />
        <div class="flex items-center justify-between px-2 text-sm text-ios-secondary">
          <span>仅显示启用项</span>
          <AppToggle v-model:value="onlyActive" aria-label="仅显示启用项" />
        </div>

        <div v-if="loading" class="py-12 text-center text-sm text-ios-secondary">加载中…</div>
        <button v-else-if="failed" type="button" class="w-full py-8 text-ios-blue" @click="load">加载失败，点击重试</button>
        <section v-else class="bg-ios-card rounded-3xl shadow-card divide-y divide-ios-separator/60">
          <div v-for="food in filteredFoods" :key="food.id" class="flex items-center gap-3 px-4 py-3.5">
            <span class="text-xl">{{ splitFoodEmoji(food.name, food.emoji).emoji }}</span>
            <button type="button" class="min-w-0 flex-1 text-left" :disabled="actionSubmitting" @click="startEdit(food)">
              <p class="truncate text-sm font-semibold" :class="food.isActive ? 'text-ios-label' : 'text-ios-secondary'">{{ splitFoodEmoji(food.name, food.emoji).label }}</p>
              <p class="text-xs text-ios-secondary">{{ food.isActive ? '可用于新记录' : '已停用' }}</p>
            </button>
            <button class="text-xs text-ios-blue" @click="startEdit(food)">编辑</button>
            <button class="text-xs" :class="food.isActive ? 'text-ios-pink' : 'text-ios-green'" :disabled="actionSubmitting" @click="toggle(food)">{{ food.isActive ? '停用' : '恢复' }}</button>
          </div>
          <p v-if="!filteredFoods.length" class="py-10 text-center text-sm text-ios-secondary">没有匹配的辅食</p>
        </section>
      </div>

      <BottomAddBar label="添加辅食" :disabled="actionSubmitting" @add="startEdit()" />
      <ManagementEditor :open="formOpen" :title="editing ? '编辑辅食' : '添加辅食'" :busy="actionSubmitting" @cancel="formOpen = false" @save="save">
          <AppInput v-model:value="name" maxlength="30" placeholder="如：玉米" />
          <FoodEmojiPicker v-model="emoji" :name="name ?? ''" />
      </ManagementEditor>
    </div>
  </AppPullToRefresh>
</template>
