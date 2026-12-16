<script setup lang="ts">
import type { VaccinationCard } from '@baby-record/shared';

defineProps<{ alert: VaccinationCard; babyName: string }>();
</script>

<template>
  <article aria-label="疫苗接种提醒" class="rounded-3xl bg-ios-card p-5 text-sm shadow-card">
    <header class="flex items-center justify-between gap-2">
      <span class="font-medium text-ios-secondary">💉　疫苗接种提醒</span>
      <RouterLink :to="{ name: 'profile-vaccinations', query: { id: alert.id } }" class="shrink-0 whitespace-nowrap text-ios-blue">详情 ›</RouterLink>
    </header>
    <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-2xl font-bold" :class="alert.tone === 'late' ? 'text-orange-700 dark:text-orange-400' : alert.tone === 'soon' ? 'text-ios-orange' : 'text-ios-blue'">{{ alert.headline }}</h3>
      <time class="text-ios-secondary" :datetime="alert.date">{{ alert.dateLabel }}</time>
    </div>
    <p class="mt-3 text-base font-semibold break-all">{{ alert.name }} · {{ alert.doseLabel }}</p>
    <p class="mt-1 text-[13px] text-ios-secondary">{{ babyName }} · {{ alert.status }}{{ alert.overdue || alert.unbooked ? ' ' + alert.date : '' }}</p>
    <div v-if="alert.today" class="mt-3 space-y-2 rounded-xl bg-ios-fill p-3 text-[13px]">
      <p class="font-semibold">出门前请准备</p>
      <p>□　预防接种证（疫苗本）</p>
      <p>□　宝宝医保卡</p>
      <p>□　家长身份证</p>
    </div>
    <footer v-if="alert.hint || alert.unbooked || alert.today || alert.overdue" class="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-ios-separator/60 pt-3">
      <span v-if="alert.hint" class="mr-auto text-xs text-ios-secondary">{{ alert.hint }}</span>
      <div v-if="alert.unbooked || alert.today || alert.overdue" class="flex items-center gap-4 text-ios-blue">
        <RouterLink v-if="alert.unbooked || alert.overdue" :class="alert.unbooked ? 'rounded-lg bg-ios-blue px-3 py-2 text-white' : ''" :to="{ name: 'profile-vaccinations', query: { id: alert.id, appointment: alert.doseId } }">{{ alert.overdue ? '重新预约' : '设置预约' }}</RouterLink>
        <RouterLink v-if="alert.today || alert.overdue" class="rounded-lg bg-ios-blue px-3 py-2 text-white" :to="{ name: 'record-vaccination', query: { plan: alert.id, pending: alert.doseId } }">记录接种</RouterLink>
      </div>
    </footer>
  </article>
</template>
