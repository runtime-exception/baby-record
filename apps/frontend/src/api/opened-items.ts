import { http } from '@/utils/request';

export const shelfLifeUnits = { hour: '小时', day: '天', month: '个月' } as const;
export type ShelfLifeUnit = keyof typeof shelfLifeUnits;
export interface OpenedItemInput {
  name: string;
  openedAt: string;
  shelfLife: number;
  unit: ShelfLifeUnit;
}
export interface OpenedItem extends OpenedItemInput {
  id: number;
  expiresAt: string;
  notification: string;
}

export const openedItemsApi = {
  list: () => http.get<{ items: OpenedItem[] }>('/opened-items'),
  save: (data: OpenedItemInput, id?: number) => id
    ? http.patch<OpenedItem>(`/opened-items/${id}`, data)
    : http.post<OpenedItem>('/opened-items', data),
  remove: (id: number) => http.delete<void>(`/opened-items/${id}`),
};
