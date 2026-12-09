<script setup lang="ts">
import AppSheet from '@/design-system/AppSheet.vue';

defineProps<{ open: boolean; title: string; busy?: boolean; saveDisabled?: boolean }>();
defineEmits<{ cancel: []; save: [] }>();
</script>

<template>
  <AppSheet :open="open" :dismissible="false" :title="title" @close="$emit('cancel')">
    <template v-if="open">
      <slot name="selection">
        <form class="space-y-3 px-5" @submit.prevent="$emit('save')">
          <fieldset class="min-w-0 space-y-3" :disabled="busy">
            <slot />
          </fieldset>
          <div class="grid grid-cols-2 gap-3 pt-2">
            <button type="button" class="rounded-2xl bg-ios-fill py-3 font-semibold text-ios-label disabled:opacity-50" :disabled="busy" @click="$emit('cancel')">取消</button>
            <button type="submit" class="rounded-2xl bg-ios-blue py-3 font-semibold text-white disabled:opacity-50" :disabled="busy || saveDisabled">{{ busy ? '保存中…' : '保存' }}</button>
          </div>
        </form>
      </slot>
    </template>
  </AppSheet>
</template>
