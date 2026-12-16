<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import HistoryView from '@/views/HistoryView.vue';
import BottomAddBar from '@/components/BottomAddBar.vue';
import AppSheet from '@/design-system/AppSheet.vue';

const router = useRouter();
const pickerOpen = ref(false);
const actions = [
  { icon: '🍚', label: '喂养', to: '/record/feeding' },
  { icon: '🧷', label: '纸尿裤', to: '/record/diaper' },
  { icon: '😴', label: '睡觉', to: '/record/sleep' },
  { icon: '💊', label: '补剂', to: '/record/activity?category=supplement' },
  { icon: '🔎', label: '辅食排敏', to: '/record/food-allergy' },
  { icon: '🤸', label: '运动', to: '/record/activity?category=exercise' },
  { icon: '🛁', label: '洗澡', to: '/record/activity?category=bath' },
  { icon: '📏', label: '身高', to: '/record/activity?category=height' },
  { icon: '⚖️', label: '体重', to: '/record/activity?category=weight' },
  { icon: '✨', label: '其他', to: '/record/activity?category=other' },
  { icon: '💉', label: '疫苗接种', to: '/record/vaccination' },
  { icon: '🌡️', label: '体温', to: '/record/temperature' },
];

function select(to: string) {
  pickerOpen.value = false;
  void router.push(to);
}
</script>

<template>
  <HistoryView title="记录" :show-back="false">
    <BottomAddBar label="添加记录" @add="pickerOpen = true" />
    <AppSheet :open="pickerOpen" title="记录类型" @close="pickerOpen = false">
      <div class="grid grid-cols-3 gap-2 px-5">
        <button v-for="action in actions" :key="action.to" type="button" class="rounded-2xl bg-ios-fill px-1 py-3 text-sm font-semibold text-ios-label" @click="select(action.to)">
          <span class="mb-1 block text-xl" aria-hidden="true">{{ action.icon }}</span>{{ action.label }}
        </button>
      </div>
      <div class="px-5 pt-4">
        <button type="button" class="w-full rounded-2xl bg-ios-fill py-3 text-ios-label" @click="pickerOpen = false">取消</button>
      </div>
    </AppSheet>
  </HistoryView>
</template>
