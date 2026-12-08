import type { FoodVo, SupplementConfigVo } from '@baby-record/shared';
import { api, explain, isCurrentBaby, report } from '../../lib/api';
import { ScheduledTask, TaskKind } from '../../lib/scheduled-tasks';

type FoodChoice = Pick<FoodVo, 'id' | 'name' | 'emoji' | 'isActive'>;
type SupplementChoice = Pick<SupplementConfigVo, 'id' | 'name' | 'emoji' | 'defaultAmount' | 'defaultUnit' | 'isActive'>;
type ChoiceRow = FoodChoice & { selected: boolean };

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    babyId: { type: String, value: '' },
    babyName: { type: String, value: '' },
    task: { type: Object, value: null as ScheduledTask | null },
    embedded: { type: Boolean, value: false },
  },
  data: {
    optionsBabyId: '', loading: true, error: '', busy: false,
    kind: 'SUPPLEMENT' as TaskKind, time: '12:00', amount: '', unit: '', remark: '',
    supplement: null as SupplementChoice | null, supplements: [] as SupplementChoice[],
    foods: [] as FoodChoice[], selectedFoods: [] as FoodChoice[], choiceOpen: false, choiceOptions: [] as ChoiceRow[],
  },
  lifetimes: {
    attached() { this.loadIfNeeded(); },
  },
  observers: {
    babyId() { this.loadIfNeeded(); },
    task() { if (!this.data.loading) this.reset(); },
  },
  methods: {
    loadIfNeeded() {
      if (this.data.babyId !== this.data.optionsBabyId) void this.loadOptions();
    },
    async loadOptions() {
      const { babyId } = this.data;
      if (!babyId || !isCurrentBaby(babyId)) return;
      this.setData({ optionsBabyId: babyId, loading: true, error: '', choiceOpen: false, choiceOptions: [] });
      try {
        const query = this.data.task ? { includeInactive: true } : undefined;
        const [supplements, foods] = await Promise.all([
          api<SupplementChoice[]>('/supplement-configs', 'GET', query, babyId),
          api<FoodChoice[]>('/foods', 'GET', query, babyId),
        ]);
        if (this.data.babyId !== babyId || !isCurrentBaby(babyId)) return;
        const { task } = this.data;
        this.setData({
          supplements: supplements.filter((item) => item.isActive || item.id === task?.supplementConfigId),
          foods: foods.filter((item) => item.isActive || task?.foodIds.includes(item.id)),
          loading: false,
        });
        this.reset();
      } catch (error) {
        if (this.data.babyId === babyId) this.setData({ error: explain(error), loading: false });
      }
    },
    reset() {
      const { task, supplements, foods } = this.data;
      this.setData({
        kind: task?.kind ?? 'SUPPLEMENT', time: task?.time ?? '12:00', amount: task?.amount ?? '',
        unit: task?.unit ?? '', remark: task?.remark ?? '',
        supplement: supplements.find((item) => item.id === task?.supplementConfigId) ?? null,
        selectedFoods: foods.filter((food) => task?.foodIds.includes(food.id)),
        choiceOpen: false, choiceOptions: [],
      });
    },
    chooseKind(event: WxEvent) { this.setData({ kind: event.currentTarget.dataset.kind as TaskKind }); },
    field(event: WxInput) { this.setData({ [String(event.currentTarget.dataset.key)]: event.detail.value }); },
    openChoices() {
      const { busy, kind, foods, supplements, supplement, selectedFoods } = this.data;
      const multiple = kind === 'COMPLEMENTARY_FOOD';
      const options = multiple ? foods : supplements;
      if (busy || !options.length || !isCurrentBaby(this.data.babyId)) return;
      const selectedIds = new Set(multiple ? selectedFoods.map((food) => food.id) : [supplement?.id]);
      this.setData({ choiceOpen: true, choiceOptions: options.map((item) => ({ ...item, selected: selectedIds.has(item.id) })) });
    },
    selectChoice(event: WxEvent) {
      if (!this.data.choiceOpen) return;
      const id = Number(event.currentTarget.dataset.id);
      const multiple = this.data.kind === 'COMPLEMENTARY_FOOD';
      this.setData({ choiceOptions: this.data.choiceOptions.map((item) => ({
        ...item, selected: multiple ? (item.id === id ? !item.selected : item.selected) : item.id === id,
      })) });
    },
    confirmChoices() {
      if (!this.data.choiceOpen) return;
      const { kind, choiceOptions, supplements, supplement, foods } = this.data;
      const selectedIds = new Set(choiceOptions.filter((item) => item.selected).map((item) => item.id));
      if (kind === 'COMPLEMENTARY_FOOD') {
        this.setData({ selectedFoods: foods.filter((food) => selectedIds.has(food.id)) });
      } else {
        const selected = supplements.find((item) => selectedIds.has(item.id));
        if (selected && selected.id !== supplement?.id) {
          this.setData({ supplement: selected, amount: selected.defaultAmount ?? '', unit: selected.defaultUnit ?? '' });
        }
      }
      this.closeChoices();
    },
    closeChoices() { this.setData({ choiceOpen: false, choiceOptions: [] }); },
    noop() {},
    cancel() { if (!this.data.busy) this.triggerEvent('cancel'); },
    async save() {
      const d = this.data;
      if (d.busy || d.loading || d.error || !d.babyId || !isCurrentBaby(d.babyId) || (d.task && !d.task.canManage)) return;
      const { babyId, task, supplement } = d;
      const common = { kind: d.kind, time: d.time, remark: d.remark.trim() };
      const foodIds = d.selectedFoods.map((item) => item.id);
      if (d.kind === 'SUPPLEMENT' ? !supplement?.id : !foodIds.length) {
        return report(new Error(d.kind === 'SUPPLEMENT' ? '请选择补剂' : '请选择至少一种辅食'));
      }
      if (d.kind === 'SUPPLEMENT' ? !supplement?.isActive : d.selectedFoods.some((item) => !item.isActive)) {
        return report(new Error('所选配置已停用，请重新选择后保存'));
      }
      const payload = d.kind === 'SUPPLEMENT' && supplement
        ? { ...common, supplementConfigId: supplement.id, amount: d.amount.trim(), unit: d.unit.trim() }
        : { ...common, foodIds };
      this.setData({ busy: true });
      try {
        const saved = await api<ScheduledTask>('/scheduled-tasks' + (task ? '/' + task.id : ''), task ? 'PATCH' : 'POST', payload, babyId);
        if (!this.data.task) this.reset();
        this.triggerEvent('saved', saved);
      } catch (error) { report(error); }
      finally { this.setData({ busy: false }); }
    },
  },
});
