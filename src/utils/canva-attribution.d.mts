import type { CanvaHistoryRecord, CanvaMarkedPage, CanvaSlideRegion } from '../types/index';

interface PageAttribution {
  page: number;
  scope: 'single' | 'shared' | 'unconfirmed';
  sharedVersion: boolean;
  creator?: { memberId: string | null; author: string; timestamp: string };
  editors: { memberId: string | null; author: string; timestamp: string; regions: CanvaSlideRegion[]; marked: boolean }[];
}

interface BackgroundCandidate {
  memberId: string;
  timestamp: string;
  pages: number[];
}

export function canvaEditedPages(record: CanvaHistoryRecord): CanvaMarkedPage[];
export function canvaPageAttributions(records: CanvaHistoryRecord[], memberIds: ReadonlyMap<string, string>): PageAttribution[];
export function canvaBackgroundCandidates(pages: PageAttribution[]): BackgroundCandidate[];
export function canvaContentAttributions(pages: PageAttribution[], candidates: BackgroundCandidate[],
  decisions: ReadonlyMap<string, 'background' | 'page-edit'>): (Omit<PageAttribution, 'scope'> & {
    scope: PageAttribution['scope'] | 'content';
  })[];
