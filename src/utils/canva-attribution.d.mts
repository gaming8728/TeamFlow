import type { CanvaHistoryRecord, CanvaSlideRegion } from '../types/index';

export function canvaPageAttributions(records: CanvaHistoryRecord[], memberIds: ReadonlyMap<string, string>): {
  page: number;
  scope: 'single' | 'shared' | 'unconfirmed';
  editors: { memberId: string | null; author: string; timestamp: string; regions: CanvaSlideRegion[] }[];
}[];
