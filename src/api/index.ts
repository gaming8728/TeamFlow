/**
 * TeamFlow v2 - Typed REST API Client
 */

import { readStoredValue, writeStoredValue } from '../utils/browser-storage';
import type { ActivitySummary, User, Project, Task, Phase, NotificationItem, SyncStatus } from '../types';
import type { ConversationGrade, ConversationGradePage, ConversationSubmission, MoruLinkRequest, MoruLinkStatus } from '../types';
import type { CanvaHistoryImport, SavedCanvaHistory } from '../types';
import type { ChecklistItem, ClassObservation, SchoolMember, SchoolMembership, TaskComment, TaskActivity, TaskWorklog, TaskWorklogInput } from '../types';

export type GeneratedTask = Pick<Task, 'phaseId' | 'title' | 'description' | 'estimatedHours' | 'priority' | 'difficulty' | 'requiredSkills'>;
export type GeneratedPhase = Pick<Phase, 'title' | 'goal' | 'order'>;

type ClaimState = Pick<Task, 'id' | 'assigneeId' | 'status' | 'updatedAt'>;
export class ClaimConflict extends Error {
  constructor(message: string, readonly task: ClaimState) { super(message); }
}
export class WorklogConflict extends Error {}
export class ApiError extends Error {
  constructor(message: string, readonly code?: string) { super(message); }
}

class ApiClient {
  private token: string | null = null;
  private abortController: AbortController = new AbortController();
  private inFlightRequests: Map<string, Promise<any>> = new Map();
  private memoryCache: Map<string, { data: any; timestamp: number }> = new Map();

  constructor() {
    this.token = readStoredValue('teamflow_auth_token') || null;
  }

  setToken(token: string | null) {
    this.token = token;
    writeStoredValue('teamflow_auth_token', token);
  }

  getToken(): string | null {
    return this.token || readStoredValue('teamflow_auth_token');
  }

  clearMemoryCache(prefix?: string) {
    if (prefix) {
      for (const k of this.memoryCache.keys()) {
        if (k.startsWith(prefix)) this.memoryCache.delete(k);
      }
    } else {
      this.memoryCache.clear();
    }
  }

  getCachedData<T = any>(endpoint: string, maxAgeMs: number = 60000): T | null {
    const cached = this.memoryCache.get(endpoint);
    if (cached && Date.now() - cached.timestamp < maxAgeMs) {
      return cached.data as T;
    }
    return null;
  }

  setCachedData(endpoint: string, data: any) {
    this.memoryCache.set(endpoint, {
      data,
      timestamp: Date.now()
    });
  }

  invalidateGet(endpoint: string) {
    this.memoryCache.delete(endpoint);
    this.inFlightRequests.delete(endpoint);
  }

  abortAll() {
    this.abortController.abort();
    this.abortController = new AbortController();
    this.inFlightRequests.clear();
    this.memoryCache.clear();
  }

  private async request<T = any>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const isGet = !options.method || options.method.toUpperCase() === 'GET';
    const cacheKey = isGet && options.cache !== 'no-store' ? endpoint : null;

    // 1. 記憶體快取攔截（10 秒內重複 GET 請求直接返回，杜絕切換頁面時對 Vercel 的重複呼叫）
    if (cacheKey) {
      const cached = this.getCachedData<T>(cacheKey, 10000);
      if (cached !== null) {
        return Promise.resolve(cached);
      }
    }

    // 2. 在席請求去重（同時間相同的請求共享同一個 Promise）
    if (cacheKey && this.inFlightRequests.has(cacheKey)) {
      return this.inFlightRequests.get(cacheKey)!;
    }

    const execute = async (): Promise<T> => {
      const headers = new Headers(options.headers || {});
      const token = this.getToken();

      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }

      if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const res = await fetch(endpoint, {
        ...options,
        signal: options.signal || this.abortController.signal,
        headers
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 409 && endpoint.endsWith('/claim') && data.task) throw new ClaimConflict(data.error, data.task);
        if (res.status === 409 && endpoint.includes('/worklogs')) throw new WorklogConflict(data.error);
        throw new ApiError(data.error || `HTTP ${res.status}: ${res.statusText}`, typeof data.code === 'string' ? data.code : undefined);
      }

      if (cacheKey) {
        if (this.inFlightRequests.get(cacheKey) === execPromise) this.setCachedData(cacheKey, data);
      } else if (!isGet) {
        // 非 GET 請求成功變更時，清空可能受影響的專案與通知快取
        if (endpoint.includes('/tasks') || endpoint.includes('/phases') || endpoint.includes('/projects')) {
          this.clearMemoryCache('/api/projects');
        }
        if (endpoint.includes('/notifications')) {
          this.clearMemoryCache('/api/notifications');
        }
      }

      return data as T;
    };
    const execPromise = execute();

    if (cacheKey) {
      this.inFlightRequests.set(cacheKey, execPromise);
      const forgetRequest = () => {
        if (this.inFlightRequests.get(cacheKey) === execPromise) {
          this.inFlightRequests.delete(cacheKey);
        }
      };
      void execPromise.then(forgetRequest, forgetRequest);
    }

    return execPromise;
  }

  submitConversationGrade(projectId: string, submission: ConversationSubmission) {
    return this.request<ConversationGrade>(`/api/projects/${encodeURIComponent(projectId)}/conversation-grades`, {
      method: 'POST',
      headers: 'slidePdf' in submission ? { 'X-TeamFlow-Slides-Pdf': '1' }
        : 'canvaContribution' in submission && submission.canvaContribution?.changes.some(change => change.comparison)
          ? { 'X-TeamFlow-Canva-Comparison': '1' } : undefined,
      body: JSON.stringify(submission)
    });
  }

  getCanvaPreview(projectId: string, shareUrl: string) {
    return this.request<{ viewUrl: string; embedUrl: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/canva-preview`,
      { method: 'POST', body: JSON.stringify({ shareUrl }) }
    );
  }

  getCanvaHistory(projectId: string, before: string | null = null, designId?: string) {
    const endpoint = `/api/projects/${encodeURIComponent(projectId)}/canva-history`;
    const params = new URLSearchParams();
    if (before) params.set('before', before);
    if (designId) params.set('designId', designId);
    return this.request<{ imports: SavedCanvaHistory[]; nextCursor: string | null }>(
      params.size ? `${endpoint}?${params}` : endpoint, { cache: 'no-store' }
    );
  }

  saveCanvaHistory(projectId: string, snapshot: CanvaHistoryImport) {
    return this.request<{ success: boolean }>(`/api/projects/${encodeURIComponent(projectId)}/canva-history`, {
      method: 'POST', body: JSON.stringify(snapshot)
    });
  }

  updateCanvaRecordMappings(projectId: string, importId: string, changes: { recordIndex: number; memberId: string }[]) {
    return this.request<{ success: boolean }>(`/api/projects/${encodeURIComponent(projectId)}/canva-history`, {
      method: 'PATCH', body: JSON.stringify({ importId, changes })
    });
  }

  getConversationGrades(projectId: string, cursor: string | null = null, taskId?: string, projectOnly = false, canvaImportId?: string) {
    const params = new URLSearchParams();
    if (cursor !== null) params.set('before', cursor);
    if (taskId !== undefined) params.set('taskId', taskId);
    if (projectOnly) params.set('scope', 'project');
    if (canvaImportId) params.set('canvaImportId', canvaImportId);
    const query = params.size ? `?${params}` : '';
    return this.request<ConversationGradePage>(`/api/projects/${encodeURIComponent(projectId)}/conversation-grades${query}`, {
      cache: 'no-store'
    });
  }

  authorizeMoru(request: MoruLinkRequest, approve: boolean) {
    return this.request<{ redirectUrl: string }>('/api/moru/link/authorize', {
      method: 'POST',
      body: JSON.stringify({ ...request, approve })
    });
  }

  getMoruLinkStatus() {
    return this.request<MoruLinkStatus>('/api/profile/moru-link', { cache: 'no-store' });
  }

  revokeMoruLink() {
    return this.request<MoruLinkStatus>('/api/profile/moru-link', { method: 'DELETE' });
  }

  // --- Schools ---
  listSchools(signal?: AbortSignal) {
    return this.request<{ schools: SchoolMembership[] }>('/api/schools', { cache: 'no-store', signal });
  }

  listSchoolMembers(schoolId: string, signal?: AbortSignal) {
    return this.request<{ members: SchoolMember[] }>(`/api/schools/${encodeURIComponent(schoolId)}/members`, { cache: 'no-store', signal });
  }

  setSchoolMember(schoolId: string, email: string, role: 'teacher' | 'student') {
    return this.request<SchoolMember>(`/api/schools/${encodeURIComponent(schoolId)}/members`, {
      method: 'PUT', body: JSON.stringify({ email, role })
    });
  }

  createSchoolClass(schoolId: string, name: string) {
    return this.request<{ id: string; name: string }>(`/api/schools/${encodeURIComponent(schoolId)}/classes`, {
      method: 'POST', body: JSON.stringify({ name })
    });
  }

  deleteSchoolClass(classId: string) {
    return this.request<{ success: boolean }>(`/api/school-classes/${encodeURIComponent(classId)}`, { method: 'DELETE' });
  }

  setClassTeacher(classId: string, teacherId: string, assigned: boolean) {
    return this.request<{ success: boolean }>(`/api/school-classes/${encodeURIComponent(classId)}/teachers/${encodeURIComponent(teacherId)}`, {
      method: assigned ? 'PUT' : 'DELETE'
    });
  }

  addClassStudent(classId: string, email: string) {
    return this.request<{ id: string; name: string }>(`/api/school-classes/${encodeURIComponent(classId)}/students`, {
      method: 'PUT', body: JSON.stringify({ email })
    });
  }

  removeClassStudent(classId: string, studentId: string) {
    return this.request<{ success: boolean }>(`/api/school-classes/${encodeURIComponent(classId)}/students/${encodeURIComponent(studentId)}`,
      { method: 'DELETE' });
  }

  observeClass(classId: string, signal?: AbortSignal) {
    return this.request<ClassObservation>(`/api/school-classes/${encodeURIComponent(classId)}/observation`, { cache: 'no-store', signal });
  }

  observeProjectWorkspace(classId: string, projectId: string, signal: AbortSignal) {
    return this.request<{ project: Project; canComment: boolean }>(
      `/api/school-classes/${encodeURIComponent(classId)}/projects/${encodeURIComponent(projectId)}/workspace`,
      { cache: 'no-store', signal }
    );
  }

  // --- Auth ---
  getActivitySummary(signal: AbortSignal) {
    return fetch('/api/public/activity-summary', { signal }).then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      return response.json() as Promise<ActivitySummary>;
    });
  }

  async login(credentials: { email: string; password: string }): Promise<{ success: boolean; token: string; user: User }> {
    const res = await this.request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials)
    });
    if (res.token) {
      this.setToken(res.token);
    }
    return res;
  }

  async register(userData: { name: string; email: string; password: string; avatarColor?: string }): Promise<{ success: boolean; token: string; user: User }> {
    const res = await this.request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(userData)
    });
    if (res.token) {
      this.setToken(res.token);
    }
    return res;
  }

  async finishGoogleLogin(confirmation?: { password?: string }): Promise<{ success: boolean; token: string; user: User }> {
    const endpoint = confirmation ? '/api/auth/google/confirm' : '/api/auth/google/session';
    const body = confirmation ? JSON.stringify({ confirm: true, password: confirmation.password }) : '{}';
    const result = await this.request(endpoint, { method: 'POST', body });
    this.setToken(result.token);
    return result;
  }

  async cancelGoogleLoginLink(): Promise<void> {
    await this.request('/api/auth/google/confirm', { method: 'POST', body: JSON.stringify({ confirm: false }) });
  }

  async startGoogleLink(): Promise<{ url: string }> {
    return this.request('/api/auth/google/link/start', { method: 'POST', body: '{}' });
  }

  async finishGoogleLink(): Promise<{ user: User }> {
    return this.request('/api/auth/google/link/complete', { method: 'POST', body: '{}' });
  }

  async setInitialPassword(password: string): Promise<{ user: User }> {
    return this.request('/api/auth/password', { method: 'POST', body: JSON.stringify({ password }) });
  }

  async getMe(): Promise<{ success: boolean; user: User }> {
    return await this.request('/api/auth/me');
  }

  async updateMe(userData: Partial<User>): Promise<{ success: boolean; user: User }> {
    return await this.request('/api/auth/me', {
      method: 'PUT',
      body: JSON.stringify(userData)
    });
  }

  async logout(): Promise<{ success: boolean }> {
    try {
      await this.request('/api/auth/logout', { method: 'POST' });
    } finally {
      this.setToken(null);
    }
    return { success: true };
  }

  // --- Projects ---
  async getProjects(): Promise<{ success: boolean; projects: Project[] }> {
    return await this.request('/api/projects');
  }

  async getProject(id: string): Promise<{ success: boolean; project: Project }> {
    return await this.request(`/api/projects/${id}`);
  }

  async createProject(projectData: Partial<Project>): Promise<{ success: boolean; project: Project }> {
    return await this.request('/api/projects', {
      method: 'POST',
      body: JSON.stringify(projectData)
    });
  }

  async updateProject(id: string, projectData: Partial<Project>): Promise<{ success: boolean; project: Project }> {
    return await this.request(`/api/projects/${id}`, {
      method: 'PUT',
      body: JSON.stringify(projectData)
    });
  }

  async deleteProject(id: string): Promise<{ success: boolean }> {
    return await this.request(`/api/projects/${id}`, {
      method: 'DELETE'
    });
  }

  async leaveProject(id: string): Promise<void> {
    await this.request(`/api/projects/${id}/membership`, { method: 'DELETE' });
  }

  async joinProject(inviteCode: string): Promise<{ success: boolean; project: Project }> {
    return await this.request('/api/projects/join', {
      method: 'POST',
      body: JSON.stringify({ inviteCode })
    });
  }

  async resetInviteCode(projectId: string): Promise<{ success: boolean; inviteCode: string }> {
    return await this.request(`/api/projects/${projectId}/reset-invite-code`, {
      method: 'POST'
    });
  }

  // --- Phases ---
  async createPhase(projectId: string, phaseData: Partial<Phase>): Promise<{ success: boolean; phase: Phase }> {
    return await this.request(`/api/projects/${projectId}/phases`, {
      method: 'POST',
      body: JSON.stringify(phaseData)
    });
  }

  async updatePhase(id: string, phaseData: Partial<Phase>): Promise<{ success: boolean; phase: Phase }> {
    return await this.request(`/api/phases/${id}`, {
      method: 'PUT',
      body: JSON.stringify(phaseData)
    });
  }

  async deletePhase(id: string): Promise<{ success: boolean }> {
    return await this.request(`/api/phases/${id}`, {
      method: 'DELETE'
    });
  }

  // --- Tasks ---
  async createTask(projectId: string, taskData: Partial<Task>): Promise<{ success: boolean; task: Task }> {
    return await this.request(`/api/projects/${projectId}/tasks`, {
      method: 'POST',
      body: JSON.stringify(taskData)
    });
  }

  claimTask(id: string, status: 'todo' | 'inprogress'): Promise<{ task: ClaimState }> {
    return this.request('/api/tasks/' + encodeURIComponent(id) + '/claim', {
      method: 'POST', body: JSON.stringify({ status })
    });
  }

  async updateTask(id: string, taskData: Partial<Task> & {
    expectedAssigneeId?: string | null;
    expectedChecklist?: ChecklistItem[];
    activityLog?: { type?: string; action?: string; details?: string };
  }): Promise<{ success: boolean; task: Pick<Task, 'status' | 'progress' | 'reviews' | 'updatedAt'> & Partial<Pick<Task, 'activities' | 'checklist'>> }> {
    return await this.request(`/api/tasks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(taskData)
    });
  }

  async reviewTask(id: string, result: 'approved' | 'rejected', feedback?: string): Promise<{ success: boolean; task: Pick<Task, 'status' | 'progress' | 'reviews' | 'updatedAt'> }> {
    return await this.request(`/api/tasks/${id}/reviews`, {
      method: 'POST',
      body: JSON.stringify({ result, feedback })
    });
  }

  async deleteTask(id: string): Promise<{ success: boolean }> {
    return await this.request(`/api/tasks/${id}`, {
      method: 'DELETE'
    });
  }

  updateTaskWorklogs(taskId: string, data: TaskWorklogInput | null, record?: TaskWorklog) {
    const endpoint = `/api/tasks/${encodeURIComponent(taskId)}/worklogs`;
    return this.request<{ task: Pick<Task, 'actualHours' | 'worklogs' | 'updatedAt'> }>(
      record ? `${endpoint}/${encodeURIComponent(record.id)}` : endpoint, {
        method: data === null ? 'DELETE' : record ? 'PUT' : 'POST',
        body: JSON.stringify({ ...data, expectedUpdatedAt: record?.updatedAt ?? record?.date ?? null })
      }
    );
  }

  // --- Task Comments ---
  async addTaskComment(taskId: string, commentData: { text: string; attachment?: any; mentions?: string[] }, signal?: AbortSignal): Promise<{
    success: boolean;
    comment: TaskComment;
    activity: TaskActivity;
  }> {
    return await this.request(`/api/tasks/${taskId}/comments`, {
      method: 'POST',
      body: JSON.stringify(commentData),
      signal
    });
  }

  async deleteTaskComment(taskId: string, commentId: string): Promise<{ success: boolean; message?: string }> {
    return await this.request(`/api/tasks/${taskId}/comments/${commentId}`, {
      method: 'DELETE'
    });
  }

  // --- Project Members ---
  async updateProjectMember(
    projectId: string,
    userId: string,
    data: { role?: string; weeklyCapacityHours?: number; skills?: any[]; learningGoals?: any[] }
  ): Promise<{ success: boolean; project: Project }> {
    return await this.request(`/api/projects/${projectId}/members/${userId}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    });
  }

  // --- Notifications ---
  async getNotifications(): Promise<{ success: boolean; notifications: NotificationItem[] }> {
    return await this.request('/api/notifications');
  }

  async markNotificationRead(id: string): Promise<{ success: boolean }> {
    return await this.request(`/api/notifications/${id}/read`, {
      method: 'PUT'
    });
  }

  async markAllNotificationsRead(): Promise<{ success: boolean }> {
    return await this.request('/api/notifications/read-all', {
      method: 'PUT'
    });
  }

  // --- Real-time Sync Ticket ---
  getSyncStatus(): Promise<SyncStatus> {
    return this.request('/api/sync/status', { cache: 'no-store' });
  }

  async getSyncTicket(): Promise<string | null> {
    try {
      const res = await this.request<{ success: boolean; ticket: string }>('/api/sync/ticket', {
        method: 'POST'
      });
      return res?.ticket || null;
    } catch (e) {
      return null;
    }
  }

  // --- AI Smart Generation ---
  async aiGeneratePhases(projectId: string): Promise<{ success: boolean; source?: string; phases: GeneratedPhase[] }> {
    return await this.request('/api/ai/generate-phases', {
      method: 'POST',
      body: JSON.stringify({ projectId })
    });
  }

  async aiGenerateTasks(projectId: string, phaseId?: string): Promise<{ success: boolean; source?: string; tasks: GeneratedTask[] }> {
    return await this.request(phaseId ? '/api/ai/generate-tasks' : '/api/ai/generate-all-tasks', {
      method: 'POST',
      body: JSON.stringify({ projectId, phaseId })
    });
  }

  async createGeneratedTasks(projectId: string, tasks: GeneratedTask[]): Promise<{ tasks: Task[] }> {
    return await this.request(`/api/projects/${encodeURIComponent(projectId)}/tasks/batch`, {
      method: 'POST',
      body: JSON.stringify({ tasks })
    });
  }

  async createGeneratedPhases(projectId: string, phases: GeneratedPhase[]): Promise<{ phases: Phase[] }> {
    return await this.request(`/api/projects/${encodeURIComponent(projectId)}/phases`, {
      method: 'POST',
      body: JSON.stringify({ phases })
    });
  }
}

export const api = new ApiClient();
