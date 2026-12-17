import { http } from '@/utils/request';
import type { vaccinationPlanChanges, VaccinationSettings, VaccinationInput, VaccinationPlan, VaccinationTemplate } from '@baby-record/shared';

const path = '/vaccinations';
export const vaccinationApi = {
  list: () => http.get<VaccinationPlan[]>(path),
  editPlan: (planId: number, data: ReturnType<typeof vaccinationPlanChanges>) =>
    http.patch(path + '/' + planId + '/plan', data),
  deletePlan: (planId: number) => http.delete(path + '/' + planId),
  templates: () => http.get<VaccinationTemplate[]>(path + '/templates'),
  create: (data: VaccinationInput) => http.post<{ id: number }>(path, data),
  preferences: (planId: number, data: Partial<VaccinationSettings>) => http.patch(path + '/' + planId + '/reminders', data),
  pause: (planId: number, paused: boolean) => http.patch(path + '/' + planId, { paused }),
  appointment: (doseId: number, date: string | null) => http.patch(path + '/doses/' + doseId + '/appointment', { date }),
  record: (doseId: number, administeredAt: string, edit: boolean) => edit
    ? http.patch(path + '/doses/' + doseId, { administeredAt })
    : http.post(path + '/doses/' + doseId, { administeredAt }),
  remove: (doseId: number) => http.delete(path + '/doses/' + doseId),
};
