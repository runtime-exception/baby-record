<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppHeader from '@/components/AppHeader.vue';
import DateTimePicker from '@/components/form/DateTimePicker.vue';
import { useAppFeedback } from '@/design-system/feedback';
import { vaccinationApi } from '@/api/vaccinations';
import { useBabyStore } from '@/stores/baby';
import { vaccinationDoseLabel, type VaccinationPlan } from '@baby-record/shared';

const route = useRoute();
const router = useRouter();
const baby = useBabyStore();
const feedback = useAppFeedback();
const plans = ref<VaccinationPlan[]>([]);
const planId = ref(Number(route.query.plan) || 0);
const pendingId = Number(route.query.pending) || 0;
const editId = Number(route.query.dose) || 0;
const initialTime = Number(route.query.time);
const time = ref<number | null>(initialTime > 0 && initialTime <= Date.now() ? initialTime : Date.now());
const busy = ref(false);
const loading = ref(true);
const failed = ref(false);
let revision = 0;
const available = computed(() => plans.value.filter((plan) => plan.next));
const selected = computed(() => plans.value.find((plan) => plan.id === planId.value));
const dose = computed(() => selected.value?.doses.find((item) => item.id === (editId || pendingId || selected.value?.next?.doseId) && (!pendingId || (!!item.appointment && !item.administeredAt))));

async function load() {
  const request = ++revision;
  loading.value = true;
  failed.value = false;
  try {
    const result = await vaccinationApi.list();
    if (request !== revision) return;
    plans.value = result;
    if (editId) {
      const plan = result.find((item) => item.doses.some((entry) => entry.id === editId && entry.administeredAt));
      const record = plan?.doses.find((entry) => entry.id === editId);
      planId.value = plan?.id ?? 0;
      if (record?.administeredAt) time.value = +new Date(record.administeredAt);
    } else if (!available.value.some((plan) => plan.id === planId.value)) {
      planId.value = 0;
    }
  } catch { if (request === revision) failed.value = true; }
  finally { if (request === revision) loading.value = false; }
}
watch(() => baby.currentBaby?.id, () => {
  plans.value = [];
  if (baby.currentBaby) void load();
}, { immediate: true });

async function save() {
  if (!dose.value || !time.value || busy.value || loading.value) return;
  if (time.value > Date.now()) return feedback.warning('接种时间不能晚于现在');
  busy.value = true;
  const from = typeof route.query.from === 'string' ? Number(route.query.from) : 0;
  try {
    await vaccinationApi.record(dose.value.id, new Date(time.value).toISOString(), !!editId);
    feedback.success('接种记录已保存');
    await router.replace(from ? { name: 'profile-vaccinations', query: { id: from } } : { name: 'record' });
  } catch { /* 保留剂次和时间，避免误记为后续一剂。 */ }
  finally { busy.value = false; }
}
</script>

<template>
  <AppHeader :title="editId ? '更正接种时间' : '疫苗接种记录'" show-back />
  <form class="mt-4 space-y-4 px-5 pb-20" @submit.prevent="save">
    <fieldset :disabled="busy" class="rounded-3xl bg-ios-card p-4 shadow-card">
      <div class="text-sm font-medium text-ios-secondary">接种时间</div>
      <DateTimePicker v-model="time" class="mt-2 w-full" />
    </fieldset>
    <section class="space-y-3 rounded-3xl bg-ios-card p-4 shadow-card">
      <label v-if="!editId && !pendingId" for="vaccination-plan" class="text-sm font-semibold">选择疫苗</label>
      <p v-if="loading" class="text-sm text-ios-secondary">加载中…</p>
      <button v-else-if="failed" type="button" class="text-sm text-ios-blue" @click="load">加载失败，点击重试</button>
      <p v-else-if="pendingId" class="text-sm">{{ dose ? selected?.name : '预约状态已改变，请返回后重新选择' }}</p>
      <p v-else-if="editId" class="text-sm">{{ selected?.name ?? '该接种记录已移除' }}</p>
      <select v-else-if="available.length" id="vaccination-plan" v-model.number="planId" :disabled="busy" class="block w-full rounded-xl bg-ios-fill p-3">
        <option :value="0" disabled>请选择疫苗</option>
        <option v-for="plan in available" :key="plan.id" :value="plan.id">{{ plan.name }} · {{ plan.completed }}/{{ plan.doses.length }}</option>
      </select>
      <div v-else class="text-sm">
        <p class="mb-2 text-ios-secondary">{{ plans.length ? '已添加的疫苗均已接种完成' : '请先为当前宝宝添加疫苗' }}</p>
        <RouterLink :to="{ name: 'profile-vaccinations', query: { add: '1', recordTime: time } }" class="text-ios-blue">去添加疫苗</RouterLink>
      </div>
      <p v-if="selected && dose" class="rounded-xl bg-ios-fill p-3 text-sm">本次记录 {{ vaccinationDoseLabel(dose.number, dose.oral) }}，共 {{ selected.doses.length }} 剂</p>
    </section>
    <button type="submit" class="w-full rounded-2xl bg-ios-blue p-3 font-semibold text-white disabled:opacity-50" :disabled="busy || loading || !dose || !time">{{ busy ? '保存中…' : '保存记录' }}</button>
  </form>
</template>
