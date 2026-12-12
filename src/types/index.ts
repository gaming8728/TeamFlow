/**
 * TeamFlow v2 - TypeScript Type Definitions
 */

export interface ActivitySummary {
  totalTasks: number;
  completedTasks: number;
  memberCount: number;
}

export interface SkillItem {
  name: string;
  level?: number | null; // 1-5, or null/undefined
}

export interface User {
  id: string;
  name: string;
  email: string;
  role?: string;
  googleLinked?: boolean;
  hasPassword?: boolean;
  avatar?: string | null;
  avatarColor?: string;
  weeklyCapacityHours?: number;
  skills?: (string | SkillItem)[];
  workPreferences?: string[];
  learningGoals?: string[];
}

export type SchoolRole = 'admin' | 'teacher' | 'student';

export const SCHOOL_ROLE_LABELS: Record<SchoolRole, string> = {
  admin: '管理員',
  teacher: '老師',
  student: '學生'
};

export interface SchoolClass {
  id: string;
  name: string;
  canObserve: boolean;
  teacherIds: string[];
}

export interface SchoolMembership {
  id: string;
  name: string;
  role: SchoolRole;
  classes: SchoolClass[];
}

export interface SchoolMember {
  id: string;
  name: string;
  email: string;
  role: SchoolRole;
}

export interface ClassObservation {
  id: string;
  name: string;
  students: { id: string; name: string; email: string }[];
  groups: {
    id: string;
    title: string;
    status: string | null;
    dueDate: string;
    members: { id: string; name: string }[];
    tasks: {
      id: string;
      title: string;
      status: TaskStatusKey;
      dueDate: string;
      assigneeId: string | null;
      collaboratorId: string | null;
      overdue: boolean;
    }[];
    completedCount: number;
    overdueCount: number;
    blockedCount: number;
  }[];
}

export interface Member {
  id: string;
  name: string;
  email?: string;
  role?: string;
  avatar?: string | null;
  avatarColor?: string;
  weeklyCapacityHours?: number;
  skills?: (string | SkillItem)[];
  workPreferences?: string[];
  learningGoals?: string[];
}

export interface CanvaSlideRegion {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface CanvaHistoryRecord {
  timestamp: string;
  author: string;
  authors?: string[];
  mappedMemberId?: string;
  minute: number | null;
  highlights?: { page: number | null; label: string; visual?: true }[];
  visualScan?: { inspected: number[]; changed: number[]; reachedEnd: boolean };
  changedPreview?: {
    page: number | null;
    hasHighlight: boolean;
    regions?: CanvaSlideRegion[];
    matchedThumbnail?: true;
    imageUrl?: string;
  };
  changedPages?: CanvaMarkedPage[];
}

export interface CanvaMarkedPage {
  page: number;
  regions?: CanvaSlideRegion[];
}

export interface CanvaHistoryDraft {
  version: 1;
  collectorRevision?: number;
  importId: string;
  designId: string;
  reachedEnd: boolean;
  records: CanvaHistoryRecord[];
}

export interface CanvaHistoryImport extends CanvaHistoryDraft {
  mappings: { author: string; memberId: string }[];
}

export interface SavedCanvaHistory extends CanvaHistoryImport {
  importedAt: string;
  importedByName: string | null;
  canEditMappings?: boolean;
}

export interface MoruLinkRequest {
  redirectUri: string;
  state: string;
  codeChallenge: string;
}

export interface MoruLinkStatus {
  linked: boolean;
  pending: boolean;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Deliverable {
  id: string;
  title: string;
  url?: string;
  date?: string;
}

export interface Blocker {
  reason: string;
  needHelpWith?: string;
  reportedAt?: string;
  resolved?: boolean;
}

export interface TaskComment {
  id: string;
  memberId: string;
  authorName?: string;
  authorRole?: 'teacher';
  authorAvatar?: string | null;
  authorColor?: string;
  text: string;
  attachment?: {
    name: string;
    size: number;
    type: string;
    data?: string;
  } | null;
  mentions?: string[];
  date: string;
}

export interface TaskActivity {
  id: string;
  type?: string;
  actorId?: string;
  actorName?: string;
  actorAvatar?: string | null;
  actorColor?: string;
  action: string;
  details?: string;
  date: string;
}

export interface TaskWorklog {
  id: string;
  memberId?: string;
  memberName: string;
  hours: number;
  note: string;
  date?: string;
  updatedAt?: string;
}

export interface TaskWorklogInput {
  minutes: number;
  note: string;
}

export interface TaskReview {
  id: string;
  reviewerId: string;
  reviewerName?: string;
  result: 'approved' | 'rejected';
  comment: string;
  date: string;
}

export type TaskStatusKey = 'backlog' | 'todo' | 'inprogress' | 'review' | 'done' | 'blocked';
export type TaskPriorityKey = 'urgent' | 'high' | 'medium' | 'low';

export interface Task {
  id: string;
  projectId: string;
  phaseId: string | null;
  title: string;
  description?: string;
  assigneeId?: string | null;
  collaboratorId?: string | null;
  status: TaskStatusKey;
  priority: TaskPriorityKey;
  difficulty?: number;
  estimatedHours: number;
  actualHours: number;
  worklogs?: TaskWorklog[];
  progress: number;
  dueDate?: string | null;
  requiredSkills?: string[];
  checklist: ChecklistItem[];
  deliverables?: Deliverable[];
  blocker?: Blocker | null;
  reviews?: TaskReview[];
  comments?: TaskComment[];
  activities?: TaskActivity[];
  logs?: any[];
  createdAt?: string;
  updatedAt?: string;
}

export interface Phase {
  id: string;
  projectId?: string;
  title: string;
  goal?: string;
  order: number;
}

export interface Project {
  id: string;
  classId?: string | null;
  schoolId?: string | null;
  title: string;
  description?: string;
  goal?: string;
  canManagePhases?: boolean;
  startDate?: string;
  dueDate?: string;
  status?: string;
  inviteCode?: string;
  requireReview?: boolean;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
  members: Member[];
  phases: Phase[];
  tasks: Task[];
  taskCount?: number;
  completedTaskCount?: number;
  progress?: number;
}

export type ConversationCriterionId = 'relevance' | 'initiative' | 'verification' | 'deliverable';
export type SlideCriterionId = 'clarity' | 'verification' | 'relevance';
export type GradeContentType = 'conversation' | 'google-slides' | 'canva';

export interface ConversationTranscript {
  fileName: string;
  text: string;
}

export interface CanvaContributionInput {
  importId: string;
  includeHighlights?: boolean;
  backgroundDecisions?: { memberId: string; action: 'background' | 'page-edit' }[];
  changes: {
    recordIndex: number; page: number; description: string;
    comparison?: { before: string; after: string };
  }[];
}

export type ConversationSubmission = {
  submissionId: string;
  taskId: string | null;
} & (
  | { contentType?: 'conversation'; shareUrl: string; transcript?: never }
  | { contentType?: 'conversation'; transcript: ConversationTranscript; shareUrl?: never }
  | { contentType: 'google-slides'; shareUrl: string; transcript?: never; slidePdf?: never }
  | { contentType: 'canva'; shareUrl: string; canvaContribution?: CanvaContributionInput; transcript?: never; slidePdf?: never }
  | { contentType: 'canva'; slidePdf: string; transcript?: never; shareUrl?: never }
);

export interface ConversationGrade {
  submissionId: string;
  projectId: string;
  memberId: string;
  taskId: string | null;
  rubricVersion: string;
  model: string;
  contentType?: GradeContentType;
  coverage?: { reviewed: number; total: number };
  pageFeedback?: { page: number; textLength?: number; imagePercent?: number; suggestion: string }[];
  contributionReport?: {
    importId: string;
    reachedEnd: boolean;
    backgroundOnlyPages?: number[];
    unconfirmedBackgroundPages?: number[];
    jointEdits?: { timestamp: string; participants: { author: string; memberId?: string }[]; pages: CanvaMarkedPage[] }[];
    members: {
      memberId: string;
      score: number | null;
      feedback: string;
      changes: {
        timestamp: string; page: number; description: string;
        source?: 'highlight' | 'scan' | 'background' | 'creation' | 'page-edit';
        modifiedByOthers?: boolean;
        observed?: string;
        backgroundPages?: number[];
        location?: { scope: 'single' } | { scope: 'shared' | 'unconfirmed' | 'content'; regions: CanvaSlideRegion[] };
        comparison?: { beforeTimestamp: string; observed: string | null };
      }[];
    }[];
  };
  maxScore: 100;
  status: 'scored' | 'insufficient_evidence';
  score: number | null;
  summary: string;
  criteria: { id: ConversationCriterionId | SlideCriterionId; score: number; maxScore?: number; reason: string; evidence: string | null }[];
  gradedAt: string;
}

export interface ConversationGradePage {
  grades: ConversationGrade[];
  nextCursor: string | null;
}

export interface NotificationItem {
  id: string;
  userId: string;
  projectId?: string;
  taskId?: string;
  senderId?: string;
  senderName?: string;
  senderAvatar?: string | null;
  senderColor?: string;
  title: string;
  content: string;
  isRead: boolean;
  createdAt: string;
}

export const PASTEL_AVATAR_COLORS = [
  '#6B8F77', // Sage Green (組長首選)
  '#687E96', // Slate Blue
  '#8B7E9B', // Lavender Purple
  '#A07855', // Warm Ochre
  '#5C8A8A', // Teal Muted
  '#9B6B6B', // Dusty Rose
  '#6B7F9B', // Soft Navy
  '#858B6B'  // Olive Sage
];

export const TASK_STATUS_CONFIG: Record<TaskStatusKey, { label: string; badgeClass: string; dotColor: string }> = {
  backlog: { label: '待分派', badgeClass: 'badge-slate', dotColor: 'var(--color-slate)' },
  todo: { label: '待處理', badgeClass: 'badge-lavender', dotColor: 'var(--color-lavender)' },
  inprogress: { label: '進行中', badgeClass: 'badge-apricot', dotColor: 'var(--color-apricot)' },
  review: { label: '待審核', badgeClass: 'badge-slate', dotColor: 'var(--color-slate-dark)' },
  done: { label: '已完成', badgeClass: 'badge-sage', dotColor: 'var(--color-sage)' },
  blocked: { label: '暫停/需協助', badgeClass: 'badge-rose', dotColor: 'var(--color-rose)' }
};

export const TASK_PRIORITY_CONFIG: Record<TaskPriorityKey, { label: string; badgeClass: string; weight: number }> = {
  urgent: { label: '緊急', badgeClass: 'badge-rose', weight: 4 },
  high: { label: '高', badgeClass: 'badge-apricot', weight: 3 },
  medium: { label: '中', badgeClass: 'badge-lavender', weight: 2 },
  low: { label: '低', badgeClass: 'badge-slate', weight: 1 }
};

export function formatDateTime(isoString?: string | null): string {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return '';
  const month = (d.getMonth() + 1).toString().padStart(2, '0');
  const day = d.getDate().toString().padStart(2, '0');
  const hour = d.getHours().toString().padStart(2, '0');
  const minute = d.getMinutes().toString().padStart(2, '0');
  return `${month}/${day} ${hour}:${minute}`;
}

export function formatWorkDuration(hours: number): string {
  const duration = Math.round(Math.abs(hours) * 6000);
  const wholeHours = Math.floor(duration / 6000);
  const minutes = (duration % 6000) / 100;
  const parts = [];
  if (wholeHours) parts.push(`${wholeHours} 小時`);
  if (minutes || !wholeHours) parts.push(`${minutes} 分鐘`);
  return `${hours < 0 ? '−' : ''}${parts.join(' ')}`;
}

export function getDaysRemaining(dueDate?: string | null): number {
  if (!dueDate) return 999;
  const target = new Date(dueDate);
  target.setHours(23, 59, 59, 999);
  const now = new Date();
  const diffTime = target.getTime() - now.getTime();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

export interface SyncStatus {
  notifications: number;
  projects: { id: string; summary: number; detail: number; personal: number }[];
}
