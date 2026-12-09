<script setup lang="ts">
defineProps<{ label: string; disabled?: boolean }>();
defineEmits<{ add: [] }>();
</script>

<template>
  <div class="h-16" aria-hidden="true" />
  <Teleport to="body">
    <div class="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 mx-auto w-full max-w-app bg-ios-bg px-5 py-2">
      <button type="button" class="w-full rounded-2xl bg-ios-blue py-3 font-semibold text-white disabled:opacity-50" :disabled="disabled" @click="$emit('add')">
        <span aria-hidden="true">＋ </span>{{ label }}
      </button>
    </div>
  </Teleport>
</template>
