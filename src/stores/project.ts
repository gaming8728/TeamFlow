import { readStoredValue, writeStoredValue } from '../utils/browser-storage';
import { defineStore } from 'pinia';
import { ref, computed, toRaw, watch } from 'vue';
import { api, ClaimConflict, WorklogConflict, type GeneratedTask, type GeneratedPhase } from '../api';
import { useAuthStore } from './auth';
import { useUiStore } from './ui';
import { useWorkspaceStore } from './workspace';
import type { ChecklistItem, Project, Task, TaskWorklog, TaskWorklogInput, Phase, NotificationItem, SyncStatus } from '../types';

const SYNC_INTERVAL_MS = 30_000;
const QUIET_SYNC_INTERVAL_MS = 60_000;

export const useProjectStore = defineStore('project', () => {
  const authStore = useAuthStore();
  const uiStore = useUiStore();
  const workspace = useWorkspaceStore();

  const projects = ref<Project[]>([]);
  const workspaceProjects = computed(() => projects.value.filter(project => (project.classId ?? null) === workspace.activeClassId));
  const activeProjectId = ref<string | null>(readStoredValue('teamflow_active_project_id') || null);
  const activeProject = ref<Project | null>(null);
  const observation = ref<{ projectId: string; classId: string; project?: Project; canComment?: boolean } | null>(null);
  const displayedProject = computed(() => observation.value ? observation.value.project ?? null : activeProject.value);
  const notifications = ref<NotificationItem[]>([]);
  const isLoading = ref(false);
  const pinStorageKey = computed(() => authStore.currentUser ? `teamflow_pins_${authStore.currentUser.id}` : null);
  const storedPins = ref<string[] | null>(null);

  watch(pinStorageKey, key => {
    const value = key ? readStoredValue(key) : null;
    storedPins.value = null;
    if (value === null) return;
    try {
      const saved: unknown = JSON.parse(value);
      if (Array.isArray(saved)) storedPins.value = saved.filter((id): id is string => typeof id === 'string');
    } catch {
      // A damaged preference can be replaced by the next pin action.
    }
  }, { immediate: true, flush: 'sync' });

  const pinnedProjectIds = computed(() => storedPins.value ?? projects.value
    .filter(project => !project.status || project.status === 'active').slice(0, 3).map(project => project.id));

  function toggleProjectPin(projectId: string) {
    if (!pinStorageKey.value || !projects.value.some(project => project.id === projectId)) return;
    const pins = pinnedProjectIds.value;
    storedPins.value = pins.includes(projectId) ? pins.filter(id => id !== projectId) : [...pins, projectId];
    writeStoredValue(pinStorageKey.value, JSON.stringify(storedPins.value));
  }

  // SSE Sync
  let eventSource: EventSource | null = null;
  let pollingTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectTimer: any = null;
  let reconnectAttempts = 0;
  let syncGeneration = 0;
  let isSyncStarting = false;
  const shortSync = import.meta.env.VITE_SHORT_SYNC === '1';
  let lastStatus: SyncStatus | null = null;
  let summaryRequest = 0;
  let detailRequest = 0;
  const pendingDetail = ref<number | null>(null);
  const projectLoadError = ref('');
  const isProjectLoading = computed(() => isLoading.value || pendingDetail.value === detailRequest);
  let notificationRequest = 0;

  const currentMember = computed(() => {
    if (!activeProject.value || !authStore.currentUser) return null;
    return activeProject.value.members.find(m => m.id === authStore.currentUser?.id || m.name === authStore.currentUser?.name) || null;
  });

  const isLeader = computed(() => {
    if (!activeProject.value || !authStore.currentUser) return false;
    return activeProject.value.createdBy === authStore.currentUser.id;
  });

  const unreadNotificationCount = computed(() => {
    return notifications.value.filter(n => !n.isRead).length;
  });

  const needsProjectDetails = ref(false);

  function observationQueryFor(projectId: string | null) {
    const project = projects.value.find(item => item.id === projectId);
    const classId = project?.classId;
    if (!project || !classId || !workspace.classTeams.some(team => team.id === classId && team.role === 'teacher')) return;
    return { class: classId, observe: project.id };
  }

  function alignActiveProject() {
    if (!workspaceProjects.value.some(project => project.id === activeProjectId.value)) {
      detailRequest++;
      activeProjectId.value = workspaceProjects.value[0]?.id ?? null;
      activeProject.value = null;
      writeStoredValue('teamflow_active_project_id', activeProjectId.value);
    }
  }
  watch(() => workspace.activeClassId, alignActiveProject);

  function applySummaries(items: Project[]) {
    projects.value = items;
    alignActiveProject();
  }

  async function fetchProjects() {
    const request = ++summaryRequest;
    const userId = authStore.currentUser?.id;
    const cached = api.getCachedData<{ success: boolean; projects: Project[] }>('/api/projects');
    if (cached?.success) applySummaries(cached.projects);
    isLoading.value = projects.value.length === 0;
    try {
      const res = await api.getProjects();
      if (request === summaryRequest && authStore.currentUser?.id === userId && res.success) applySummaries(res.projects);
    } finally {
      if (request === summaryRequest) isLoading.value = false;
    }
  }

  function refreshCurrentView() {
    if (needsProjectDetails.value && activeProjectId.value) {
      return fetchActiveProject(activeProjectId.value, true);
    }
    return fetchProjects();
  }

  async function fetchActiveProject(projectId: string, isSilent = false, openInWorkspace = false) {
    if (!projectId || observationQueryFor(projectId)) return;
    const request = ++detailRequest;
    pendingDetail.value = request;
    projectLoadError.value = '';

    // SWR 機制：若記憶體中有快取資料，先立即回填，避免切換頁面時呈現空白卡頓
    const cached = api.getCachedData<{ success: boolean; project: Project }>(`/api/projects/${projectId}`);
    if (cached && cached.success && cached.project) {
      if (activeProjectId.value === cached.project.id && (cached.project.classId ?? null) === workspace.activeClassId) {
        activeProject.value = cached.project;
        activeProjectId.value = cached.project.id;
      }
    }

    try {
      const res = await api.getProject(projectId);
      if (res && res.success && res.project) {
        // 確保返回的專案與當前選取的 ID 相符，防止競態條件覆蓋
        if (request === detailRequest && activeProjectId.value === res.project.id) {
          const classId = res.project.classId ?? null;
          if (classId !== workspace.activeClassId) {
            if (!openInWorkspace) return;
            if (classId && !workspace.classTeams.some(team => team.id === classId)) {
              await workspace.refresh();
              if (request !== detailRequest) return;
            }
            if (!workspace.select(classId)) return;
          }
          if (openInWorkspace && !projects.value.some(project => project.id === projectId)) projects.value.push(res.project);
          activeProject.value = res.project;
          activeProjectId.value = res.project.id;
          writeStoredValue('teamflow_active_project_id', res.project.id);
          syncProjectSummary(res.project.id);
          return true;
        }
      }
    } catch (err: any) {
      if (request === detailRequest && err.name !== 'AbortError') {
        projectLoadError.value = '無法載入專題，請重試。';
        if (!isSilent) uiStore.showToast('載入專案失敗：' + err.message, 'danger');
      }
    } finally {
      if (pendingDetail.value === request) pendingDetail.value = null;
    }
  }

  function setActiveProject(projectId: string) {
    const summary = projects.value.find(project => project.id === projectId);
    if (summary && (summary.classId ?? null) !== workspace.activeClassId) workspace.select(summary.classId ?? null);
    if (activeProjectId.value !== projectId) {
      activeProjectId.value = projectId;
      writeStoredValue('teamflow_active_project_id', projectId);

      // 若快取中已有目標專案，直接毫秒級切換；若無快取才暫時將 activeProject 置為 null 以便呈現 skeleton
      const cached = api.getCachedData<{ success: boolean; project: Project }>(`/api/projects/${projectId}`);
      if (cached?.success && cached.project && (cached.project.classId ?? null) === workspace.activeClassId) {
        activeProject.value = cached.project;
      } else {
        activeProject.value = null;
      }
    }
    return fetchActiveProject(projectId, false, true);
  }

  function resetAll() {
    stopRealtimeSync();
    lastStatus = null;
    summaryRequest++;
    detailRequest++;
    pendingDetail.value = null;
    projectLoadError.value = '';
    notificationRequest++;
    projects.value = [];
    activeProject.value = null;
    activeProjectId.value = null;
    notifications.value = [];
    isLoading.value = false;
    writeStoredValue('teamflow_active_project_id', null);
  }

  async function createProject(projectData: Partial<Project>) {
    const res = await api.createProject(projectData);
    if (res && res.success && res.project) {
      projects.value.push(res.project);
      setActiveProject(res.project.id);
      uiStore.showToast(`專案「${res.project.title}」建立成功！✨`, 'success');
      return res.project;
    }
  }

  async function updateProject(projectData: Partial<Project>) {
    if (!activeProject.value) return;
    const res = await api.updateProject(activeProject.value.id, projectData);
    if (res && res.success && res.project) {
      activeProject.value = res.project;
      const idx = projects.value.findIndex(p => p.id === res.project.id);
      if (idx >= 0) projects.value[idx] = res.project;
      uiStore.showToast('專案設定已儲存！', 'success');
    }
  }

  async function deleteProject(projectId: string) {
    const res = await api.deleteProject(projectId);
    if (res && res.success) {
      projects.value = projects.value.filter(p => p.id !== projectId);
      if (activeProjectId.value === projectId) {
        alignActiveProject();
        if (activeProjectId.value) void fetchActiveProject(activeProjectId.value);
      }
      uiStore.showToast('專案已成功刪除！', 'info');
    }
  }

  function removeProjectMembership(projectId: string) {
    api.invalidateGet('/api/projects');
    api.invalidateGet(`/api/projects/${projectId}`);
    summaryRequest++;
    isLoading.value = false;

    const pins = storedPins.value;
    if (pinStorageKey.value && pins?.includes(projectId)) {
      storedPins.value = pins.filter(id => id !== projectId);
      writeStoredValue(pinStorageKey.value, JSON.stringify(storedPins.value));
    }
    applySummaries(projects.value.filter(project => project.id !== projectId));
  }

  async function leaveProject(projectId: string) {
    const userId = authStore.currentUser?.id;
    await api.leaveProject(projectId);
    if (authStore.currentUser?.id === userId) removeProjectMembership(projectId);
  }

  async function joinProject(inviteCode: string) {
    const res = await api.joinProject(inviteCode);
    if (res && res.success && res.project) {
      const exists = projects.value.some(p => p.id === res.project.id);
      if (!exists) projects.value.push(res.project);
      setActiveProject(res.project.id);
      uiStore.showToast(`成功加入專案「${res.project.title}」！🎉`, 'success');
      return res.project;
    }
  }

  async function resetProjectInviteCode(projectId: string) {
    const { inviteCode } = await api.resetInviteCode(projectId);
    const summary = projects.value.find(project => project.id === projectId);
    if (summary) summary.inviteCode = inviteCode;
    if (activeProject.value?.id === projectId) {
      activeProject.value.inviteCode = inviteCode;
    }
  }

  function syncProjectSummary(projectId?: string) {
    const targetId = projectId || activeProjectId.value;
    if (!targetId) return;
    const projIdx = projects.value.findIndex(p => p.id === targetId);
    if (projIdx < 0) return;

    if (activeProject.value && activeProject.value.id === targetId) {
      const tasks = activeProject.value.tasks || [];
      const doneCount = tasks.filter(t => t.status === 'done').length;
      projects.value[projIdx].tasks = tasks;
      projects.value[projIdx].taskCount = tasks.length;
      projects.value[projIdx].completedTaskCount = doneCount;
      projects.value[projIdx].updatedAt = tasks.reduce<string | undefined>((latest, task) => {
        const updatedAt = task.updatedAt || task.createdAt;
        return updatedAt && (!latest || updatedAt > latest) ? updatedAt : latest;
      }, projects.value[projIdx].createdAt);
      projects.value[projIdx].progress = tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : 0;
    }
  }

  // --- Task Operations (支援樂觀更新與失敗回滾) ---
  async function saveTask({ expectedAssigneeId, expectedChecklist, activityLog, ...taskData }: Partial<Task> & {
    expectedAssigneeId?: string | null;
    expectedChecklist?: ChecklistItem[];
    activityLog?: { type?: string; action?: string; details?: string };
  }) {
    if (observation.value) return;
    const project = activeProject.value;
    if (!project) return;
    let savedTask: Task | undefined;

    if (taskData.id) {
      const idx = project.tasks.findIndex(t => t.id === taskData.id);
      const originalTask = project.tasks[idx];
      const optimisticTask = originalTask ? { ...originalTask, ...taskData } as Task : null;

      // 樂觀更新：先更新記憶體畫面
      if (optimisticTask) {
        project.tasks[idx] = optimisticTask;
        syncProjectSummary();
      }

      try {
        // 留言與活動由各自的操作寫入，普通任務編輯只送任務欄位。
        const { comments, activities, reviews, actualHours, worklogs, checklist, ...fields } = taskData;
        const res = await api.updateTask(taskData.id, {
          ...fields, expectedAssigneeId, expectedChecklist, activityLog,
          ...(expectedChecklist && { checklist })
        });
        if (res && res.success && res.task) {
          const currentProject = activeProject.value;
          if (currentProject?.id === project.id) {
            const currentIdx = currentProject.tasks.findIndex(task => task.id === taskData.id);
            const currentTask = currentProject.tasks[currentIdx];
            if (currentTask && (!currentTask.updatedAt || !res.task.updatedAt || currentTask.updatedAt <= res.task.updatedAt)) {
              savedTask = { ...currentTask, ...res.task };
              currentProject.tasks[currentIdx] = savedTask;
            }
          }
        }
      } catch (err: any) {
        // 失敗回滾
        if (originalTask && activeProject.value === project && toRaw(project.tasks[idx]) === optimisticTask) {
          project.tasks[idx] = originalTask;
          syncProjectSummary();
        }
        uiStore.showToast('更新任務失敗：' + err.message, 'danger');
        if (expectedChecklist && activeProject.value?.id === project.id && !observation.value) {
          api.invalidateGet(`/api/projects/${project.id}`);
          await fetchActiveProject(project.id, true);
        }
        throw err;
      }
    } else {
      const res = await api.createTask(project.id, taskData);
      if (res && res.success && res.task) {
        if (activeProject.value?.id === project.id && !activeProject.value.tasks.some(task => task.id === res.task.id)) {
          activeProject.value.tasks.push(res.task);
        }
        savedTask = res.task;
      }
    }
    syncProjectSummary(project.id);
    return savedTask;
  }

  async function deleteTask(taskId: string) {
    if (!activeProject.value) return;
    const res = await api.deleteTask(taskId);
    if (res && res.success) {
      activeProject.value.tasks = activeProject.value.tasks.filter(t => t.id !== taskId);
      syncProjectSummary();
      uiStore.showToast('任務已成功刪除！', 'info');
    }
  }

  const pendingClaims = new Set<string>();

  async function moveTask(taskId: string, targetStatus: Task['status']) {
    if (observation.value) return false;
    if (!activeProject.value) return false;
    const storedTask = activeProject.value.tasks.find(t => t.id === taskId);
    if (!storedTask) return false;
    const task = { ...storedTask };
    const isRequireReview = activeProject.value.requireReview !== false;
    if (!isRequireReview && targetStatus === 'review') targetStatus = 'done';

    if (task.status === targetStatus) return true;

    const currentUserId = authStore.currentUser?.id;

    if (isLeader.value && task.assigneeId && task.assigneeId !== currentUserId
        && ['inprogress', 'review', 'done'].includes(task.status)) {
      uiStore.showToast('組長不能撤回其他成員進行中、待審核或已完成的任務；請由任務負責人調整，或透過正式審核流程退回。', 'warning');
      return false;
    }

    if (isLeader.value && task.assigneeId && task.assigneeId !== currentUserId
        && (targetStatus === 'inprogress' || targetStatus === 'review')) {
      uiStore.showToast('組長只能調整任務負責人；「進行中」與「提審」須由任務負責人操作。', 'warning');
      return false;
    }

    if (targetStatus === 'backlog' && !isLeader.value && task.assigneeId && task.assigneeId !== currentUserId) {
      uiStore.showToast('只有組長可以釋回其他成員負責的任務。', 'warning');
      return false;
    }

    const sourceStatus = task.status;

    // --- 來源 1: 待分派 (backlog) ---
    if (sourceStatus === 'backlog') {
      if (targetStatus === 'todo' || targetStatus === 'inprogress') {
        if (pendingClaims.has(taskId)) return false;
        pendingClaims.add(taskId);
        const projectId = activeProject.value.id;
        const token = authStore.token;
        try {
          let state;
          let claimed = true;
          try {
            state = (await api.claimTask(taskId, targetStatus)).task;
          } catch (error) {
            if (!(error instanceof ClaimConflict)) throw error;
            state = error.task;
            claimed = false;
          }
          if (authStore.token !== token) return false;
          api.invalidateGet('/api/projects/' + projectId);
          const project = activeProject.value;
          if (project?.id !== projectId) return claimed;
          const current = project.tasks.find(item => item.id === taskId);
          if (current && (!current.updatedAt || !state.updatedAt || current.updatedAt <= state.updatedAt)) {
            Object.assign(current, state);
          }
          const owner = project.members.find(member => member.id === state.assigneeId);
          uiStore.showToast(claimed ? `您已接手「${task.title}」。`
            : owner ? `「${task.title}」已由${owner.name}接手。` : '任務狀態已更新，目前無法接手。',
            claimed ? 'success' : 'info');
          return claimed;
        } catch (error) {
          if (authStore.token === token) uiStore.showToast(error instanceof Error ? error.message : '無法確認接手結果。', 'warning');
          return false;
        } finally {
          pendingClaims.delete(taskId);
        }
      }
      if (targetStatus === 'review' || targetStatus === 'done') {
        // 規則 5: 不可以將待分派任務拖到待審核或是已完成
        uiStore.showToast(
          `⚠️ 規則限制：尚未指派的任務無法直接跳過執行階段移至「${targetStatus === 'review' ? '待審核' : '已完成'}」，請先接手並開始進行！`,
          'warning'
        );
        return false;
      }
      if (targetStatus === 'blocked') {
        uiStore.showToast('請先接手任務，再告訴組員你需要什麼協助。', 'warning');
        return false;
      }
    }

    // --- 來源 2: 待處理 (todo) ---
    if (sourceStatus === 'todo') {
      if (targetStatus === 'backlog') {
        // 規則 6: 將待處理任務拖到待分派表示自己放棄接手該任務
        task.assigneeId = null;
        task.status = 'backlog';
        await saveTask(task);
        uiStore.showToast(`您已放棄接手任務「${task.title}」，已釋回「待分派」池供其他組員領取。`, 'info');
        return true;
      }
      if (targetStatus === 'inprogress') {
        // 規則 7: 將待處理任務拖到進行中表示自己要進行該任務
        if (!task.assigneeId && currentUserId) {
          task.assigneeId = currentUserId;
        }
        task.status = 'inprogress';
        await saveTask(task);
        uiStore.showToast(`任務「${task.title}」已開始進行！`, 'success');
        return true;
      }
      if (targetStatus === 'review' || targetStatus === 'done') {
        // 規則 8: 不可以將待處理任務拖到待審核或是已完成
        uiStore.showToast(
          `⚠️ 規則限制：待處理任務尚未進行，無法直接提交審核或結案，請先切換至「進行中」完成成果！`,
          'warning'
        );
        return false;
      }
      if (targetStatus === 'blocked') {
        uiStore.openModal('modal-blocker-prompt', task);
        return true;
      }
    }

    // --- 來源 3: 進行中 (inprogress) ---
    if (sourceStatus === 'inprogress') {
      if (targetStatus === 'todo') {
        // 規則 9: 將進行中任務拖曳到待處理表示暫時不進行該任務 (保留接手人)
        task.status = 'todo';
        await saveTask(task);
        uiStore.showToast(`任務「${task.title}」已暫時擱置，移回「待處理」清單。`, 'info');
        return true;
      }
      if (targetStatus === 'backlog') {
        // 規則 10: 將進行中任務拖曳到待分派中表示不進行該任務且放棄接手該任務
        task.assigneeId = null;
        task.status = 'backlog';
        await saveTask(task);
        uiStore.showToast(`您已取消接手任務「${task.title}」，已釋回「待分派」供其他成員領取。`, 'info');
        return true;
      }
      if (targetStatus === 'review') {
        if (!activeProject.value.members.some(member => member.id !== task.assigneeId)) {
          uiStore.showToast('目前沒有其他組員可審核，請先邀請組員加入。', 'warning');
          return false;
        }
        // 規則 11: 進行中拖曳到待審核表示提交結果，由協作者、組長或其他成員進行成果審核
        task.status = 'review';
        await saveTask(task);
        uiStore.showToast(`任務「${task.title}」已提交審核！等待其他組員或組長進行成果審查。`, 'success');
        return true;
      }
      if (targetStatus === 'done') {
        // 未提及情境：進行中直接拖至已完成
        if (isRequireReview) {
          uiStore.showToast('這個專題需要成果審核。請先提交成果，讓其他組員一起確認。', 'warning');
          return false;
        } else {
          task.status = 'done';
          task.progress = 100;
          await saveTask(task);
          uiStore.showToast(`任務「${task.title}」已正式結案！🎉`, 'success');
          return true;
        }
      }
      if (targetStatus === 'blocked') {
        uiStore.openModal('modal-blocker-prompt', task);
        return true;
      }
    }

    // --- 來源 4: 待審核 (review) ---
    if (sourceStatus === 'review') {
      if (targetStatus === 'inprogress') {
        // 撤回審核或退回修改
        task.status = 'inprogress';
        await saveTask(task);
        uiStore.showToast(`任務「${task.title}」已返回進行中狀態。`, 'info');
        return true;
      }
      if (targetStatus === 'done') {
        // 規則 11: 經過所有其他成員審核通過後自動移至已完成
        // 主責人不可自行拖入已完成結案（防自審自批）
        if (task.assigneeId === currentUserId) {
          uiStore.showToast('請等其他組員在任務詳情中確認成果。', 'warning');
          return false;
        }
        // 若為其他成員或組長，開啟審核抽屜引導審核
        uiStore.openModal('modal-task-detail', task);
        uiStore.showToast('請於右側審核面板輸入審核意見並確認核准。', 'info');
        return false;
      }
      if (targetStatus === 'backlog' || targetStatus === 'todo') {
        uiStore.showToast('⚠️ 規則限制：待審核任務須先退回或撤回至「進行中」方可重新調整。', 'warning');
        return false;
      }
    }

    // --- 來源 5: 暫停/需協助 (blocked) ---
    if (sourceStatus === 'blocked') {
      if (targetStatus === 'inprogress') {
        // 障礙排除，恢復進行
        task.blocker = null as any;
        task.status = 'inprogress';
        await saveTask(task);
        uiStore.showToast(`太棒了！任務「${task.title}」阻礙已排除，已恢復進行！`, 'success');
        return true;
      }
      if (targetStatus === 'todo') {
        task.blocker = null as any;
        task.status = 'todo';
        await saveTask(task);
        uiStore.showToast(`任務「${task.title}」已移回待處理。`, 'info');
        return true;
      }
      if (targetStatus === 'backlog') {
        task.blocker = null as any;
        task.assigneeId = null;
        task.status = 'backlog';
        await saveTask(task);
        uiStore.showToast(`您已放棄接手卡關任務「${task.title}」，已釋回待分派。`, 'info');
        return true;
      }
      if (targetStatus === 'review' || targetStatus === 'done') {
        uiStore.showToast('⚠️ 規則限制：暫停中的任務需先排除問題並回到「進行中」完成成果後方可提審或結案！', 'warning');
        return false;
      }
    }

    // --- 來源 6: 已完成 (done) ---
    if (sourceStatus === 'done') {
      if (targetStatus === 'review') {
        uiStore.showToast('⚠️ 規則限制：已完成之任務不可直接移回「待審核」，若需修改請先移至進行中或待處理！', 'warning');
        return false;
      }
      // 重置審核狀態
      task.reviews = [];
      if (targetStatus === 'inprogress') {
        task.status = 'inprogress';
        task.progress = 80;
        await saveTask(task);
        uiStore.showToast(`任務「${task.title}」已重啟進行！`, 'info');
        return true;
      }
      if (targetStatus === 'backlog') {
        task.assigneeId = null;
        task.status = 'backlog';
        task.progress = 0;
        await saveTask(task);
        uiStore.showToast(`任務「${task.title}」已重設並釋回待分派池。`, 'info');
        return true;
      }
      if (targetStatus === 'todo') {
        task.status = 'todo';
        task.progress = 50;
        await saveTask(task);
        uiStore.showToast(`任務「${task.title}」已重啟並排入待處理。`, 'info');
        return true;
      }
    }

    task.status = targetStatus;
    if (targetStatus === 'done') {
      task.progress = 100;
    }

    await saveTask(task);
    uiStore.showToast(`任務「${task.title}」已移至 ${targetStatus}`, 'success');
    return true;
  }

  async function updateTaskWorklogs(taskId: string, data: TaskWorklogInput | null, record?: TaskWorklog) {
    const project = activeProject.value;
    if (observation.value || !project?.tasks.some(task => task.id === taskId)) return false;

    try {
      const { task: changes } = await api.updateTaskWorklogs(taskId, data, record);
      const currentProject = activeProject.value;
      const task = currentProject?.id === project.id ? currentProject.tasks.find(task => task.id === taskId) : undefined;
      if (task && (!task.updatedAt || !changes.updatedAt || task.updatedAt <= changes.updatedAt)) {
        Object.assign(task, changes);
        syncProjectSummary(project.id);
      } else if (task) {
        await fetchActiveProject(project.id, true);
      }
      return true;
    } catch (error) {
      if (error instanceof WorklogConflict && activeProject.value?.id === project.id && !observation.value) {
        api.invalidateGet(`/api/projects/${project.id}`);
        await fetchActiveProject(project.id, true);
      }
      throw error;
    }
  }

  // --- Task Comments ---
  async function saveTaskComment(taskId: string, commentData: { text: string; attachment?: any; mentions?: string[] }) {
    const project = displayedProject.value;
    if (!project?.tasks.some(task => task.id === taskId) || (observation.value && !observation.value.canComment)) return;
    const res = await api.addTaskComment(taskId, commentData);
    if (res && res.success) {
      const task = displayedProject.value?.id === project.id ? displayedProject.value.tasks.find(t => t.id === taskId) : undefined;
      if (task) {
        if (!task.comments) task.comments = [];
        if (!task.activities) task.activities = [];
        if (res.comment && !task.comments.some(c => c.id === res.comment.id)) {
          task.comments.push(res.comment);
        }
        if (res.activity && !task.activities.some(a => a.id === res.activity.id)) {
          task.activities.push(res.activity);
        }
      }
      return res;
    }
  }

  async function deleteTaskComment(taskId: string, commentId: string) {
    const project = displayedProject.value;
    if (!project) return;
    const res = await api.deleteTaskComment(taskId, commentId);
    if (res && res.success) {
      const task = project.tasks.find(t => t.id === taskId);
      if (task && task.comments) {
        task.comments = task.comments.filter(c => c.id !== commentId);
      }
      uiStore.showToast('留言已成功刪除！', 'info');
      return true;
    }
  }

  // --- Task Reviews ---
  async function submitReview(taskId: string, result: 'approved' | 'rejected', feedback?: string) {
    const project = activeProject.value;
    const task = project?.tasks.find(item => item.id === taskId);
    if (!project || !task) return false;

    try {
      const response = await api.reviewTask(taskId, result, feedback);
      const currentProject = activeProject.value;
      if (currentProject?.id !== project.id) return true;
      const currentTask = currentProject.tasks.find(item => item.id === taskId);
      if (!currentTask) return true;
      if (!currentTask.updatedAt || !response.task.updatedAt || currentTask.updatedAt <= response.task.updatedAt) {
        Object.assign(currentTask, response.task);
      }
      syncProjectSummary(project.id);
      if (result === 'rejected') {
        uiStore.showToast(`任務「${task.title}」已退回修改。`, 'warning');
      } else if (response.task.status === 'done') {
        uiStore.showToast(`全員審核通過！任務「${task.title}」已結案。`, 'success');
      } else {
        uiStore.showToast('已記錄您的核准，其他組員仍可繼續審核。', 'info');
      }
      return true;
    } catch (error) {
      uiStore.showToast(error instanceof Error ? error.message : '無法儲存審核結果。', 'danger');
      return false;
    }
  }

  function approveTaskReview(taskId: string, feedback?: string) {
    return submitReview(taskId, 'approved', feedback);
  }

  function rejectTaskReview(taskId: string, feedback?: string) {
    return submitReview(taskId, 'rejected', feedback);
  }

  // --- Phase Operations ---
  async function savePhase(phaseData: Partial<Phase> & { id?: string }) {
    if (!activeProject.value) return;
    if (phaseData.id) {
      const res = await api.updatePhase(phaseData.id, phaseData);
      if (res && res.success && res.phase) {
        const idx = activeProject.value.phases.findIndex(p => p.id === res.phase.id);
        if (idx >= 0) activeProject.value.phases[idx] = res.phase;
        uiStore.showToast('階段分區已更新！', 'success');
      }
    } else {
      const res = await api.createPhase(activeProject.value.id, phaseData);
      if (res && res.success && res.phase) {
        activeProject.value.phases.push(res.phase);
        uiStore.showToast(`階段分區「${res.phase.title}」新增成功！`, 'success');
      }
    }
  }

  async function deletePhase(phaseId: string) {
    if (!activeProject.value) return;
    const res = await api.deletePhase(phaseId);
    if (res && res.success) {
      activeProject.value.phases = activeProject.value.phases.filter(p => p.id !== phaseId);
      activeProject.value.tasks = activeProject.value.tasks.filter(t => t.phaseId !== phaseId);
      uiStore.showToast('階段分區及所屬任務已成功刪除！', 'info');
    }
  }

  async function addGeneratedTasks(projectId: string, tasks: GeneratedTask[]) {
    const result = await api.createGeneratedTasks(projectId, tasks);
    const project = activeProject.value;
    if (project?.id === projectId) {
      const currentIds = new Set(project.tasks.map(task => task.id));
      project.tasks.push(...result.tasks.filter(task => !currentIds.has(task.id)));
      syncProjectSummary();
    }
  }

  async function addGeneratedPhases(projectId: string, phases: GeneratedPhase[]) {
    const result = await api.createGeneratedPhases(projectId, phases);
    const project = activeProject.value;
    if (project?.id === projectId) {
      const currentIds = new Set(project.phases.map(phase => phase.id));
      project.phases.push(...result.phases.filter(phase => !currentIds.has(phase.id)));
    }
  }

  // --- Project Members ---
  async function updateProjectMember(userId: string, data: any) {
    if (!activeProject.value) return;
    const res = await api.updateProjectMember(activeProject.value.id, userId, data);
    if (res && res.success && res.project) {
      activeProject.value = res.project;
      const idx = projects.value.findIndex(p => p.id === res.project.id);
      if (idx !== -1) projects.value[idx] = res.project;
      uiStore.showToast('專案組員檔案已成功儲存！✨', 'success');
    }
    return res;
  }

  // --- Project Status (Archive / Unarchive) ---
  async function archiveProject(id?: string) {
    const targetId = id || activeProject.value?.id;
    if (!targetId) return;
    const res = await api.updateProject(targetId, { status: 'archived' });
    if (res && res.success && res.project) {
      if (activeProject.value?.id === targetId) activeProject.value = res.project;
      const idx = projects.value.findIndex(p => p.id === targetId);
      if (idx !== -1) projects.value[idx] = res.project;
      uiStore.showToast('專案已成功封存！📦', 'info');
    }
  }

  async function unarchiveProject(id?: string) {
    const targetId = id || activeProject.value?.id;
    if (!targetId) return;
    const res = await api.updateProject(targetId, { status: 'active' });
    if (res && res.success && res.project) {
      if (activeProject.value?.id === targetId) activeProject.value = res.project;
      const idx = projects.value.findIndex(p => p.id === targetId);
      if (idx !== -1) projects.value[idx] = res.project;
      uiStore.showToast('專案已恢復為進行中！🚀', 'success');
    }
  }

  // --- Notifications ---
  async function fetchNotifications(announceChanges = false) {
    if (!authStore.isLoggedIn) return;
    const request = ++notificationRequest;
    const token = authStore.token;
    try {
      const res = await api.getNotifications();
      if (res && res.success && request === notificationRequest && authStore.token === token) {
        if (announceChanges) {
          const known = new Set(notifications.value.map(item => item.id));
          const newest = res.notifications.find(item => !item.isRead && !known.has(item.id));
          if (newest) uiStore.showToast('🔔 ' + newest.title, 'info');
        }
        notifications.value = res.notifications;
        return true;
      }
    } catch {}
  }

  async function markNotificationRead(id: string) {
    await api.markNotificationRead(id);
    const notif = notifications.value.find(n => n.id === id);
    if (notif) notif.isRead = true;
  }

  async function markAllNotificationsRead() {
    await api.markAllNotificationsRead();
    notifications.value.forEach(n => { n.isRead = true; });
  }

  async function checkSyncStatus(generation: number) {
    isSyncStarting = true;
    try {
      const status = await api.getSyncStatus();
      if (generation !== syncGeneration) return SYNC_INTERVAL_MS;
      const previous = new Map(lastStatus?.projects.map(project => [project.id, project]));
      let refreshSummaries = !lastStatus || previous.size !== status.projects.length;
      const changedDetails = new Set<string>();
      for (const project of status.projects) {
        const old = previous.get(project.id);
        if (old?.summary !== project.summary) refreshSummaries = true;
        if (old?.detail !== project.detail || old?.personal !== project.personal) {
          changedDetails.add(project.id);
          api.invalidateGet('/api/projects/' + project.id);
        }
        previous.delete(project.id);
      }
      for (const removedId of previous.keys()) api.invalidateGet('/api/projects/' + removedId);

      if (refreshSummaries) {
        api.invalidateGet('/api/projects');
        await fetchProjects();
        if (generation !== syncGeneration) return SYNC_INTERVAL_MS;
      }
      const id = activeProjectId.value;
      const refreshDetail = needsProjectDetails.value && id && (changedDetails.has(id) || activeProject.value?.id !== id);
      if (id && refreshDetail) {
        if (!await fetchActiveProject(id, true)) return SYNC_INTERVAL_MS;
        if (generation !== syncGeneration) return SYNC_INTERVAL_MS;
      }
      const refreshNotifications = status.notifications !== lastStatus?.notifications;
      if (refreshNotifications) {
        api.invalidateGet('/api/notifications');
        if (!await fetchNotifications(!!lastStatus)) return SYNC_INTERVAL_MS;
      }
      if (generation === syncGeneration) lastStatus = status;
      return refreshSummaries || changedDetails.size > 0 || refreshDetail || refreshNotifications
        ? SYNC_INTERVAL_MS
        : QUIET_SYNC_INTERVAL_MS;
    } catch {
      // Keep the last applied revisions so the next foreground check retries.
      return SYNC_INTERVAL_MS;
    } finally {
      if (generation === syncGeneration) isSyncStarting = false;
    }
  }

  async function pollSyncStatus(generation: number) {
    if (generation !== syncGeneration || document.hidden || !authStore.isLoggedIn) return;
    const nextInterval = await checkSyncStatus(generation);
    if (generation !== syncGeneration || document.hidden || !authStore.isLoggedIn) return;
    pollingTimer = setTimeout(() => {
      pollingTimer = null;
      void pollSyncStatus(generation);
    }, nextInterval);
  }

  function resumeSync() {
    if (!shortSync) {
      void refreshCurrentView().catch(() => {});
      void fetchNotifications();
    }
    void startRealtimeSync();
  }

  // --- Real-time SSE Sync Service ---
  async function startRealtimeSync() {
    // 頁面處於隱藏狀態 (使用者切換分頁/最小化) 或未登入時，暫停啟動連線，避免無人操作時背景打爆後端
    if (typeof document !== 'undefined' && document.hidden) {
      return;
    }
    if (!authStore.isLoggedIn) {
      return;
    }

    if (shortSync) {
      if (pollingTimer || isSyncStarting) return;
      await pollSyncStatus(syncGeneration);
      return;
    }

    if (isSyncStarting || (eventSource && eventSource.readyState !== EventSource.CLOSED)) {
      return; // 全域單例保護：已存在運行中連線則不重複建立
    }
    stopRealtimeSync();
    if (typeof EventSource === 'undefined') return;

    const generation = syncGeneration;
    isSyncStarting = true;
    try {
      // 透過授權 Header 交換短效一次性 Ticket，降低 Session Token 暴露於 Query 參數之風險
      const ticket = await api.getSyncTicket();
      if (generation !== syncGeneration) return;
      const query = ticket
        ? `?ticket=${encodeURIComponent(ticket)}`
        : (authStore.token ? `?token=${encodeURIComponent(authStore.token)}` : '');

      eventSource = new EventSource(`/api/sync/events${query}`);
      eventSource.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          // 收到後端正常連線或循環訊息，重置退避嘗試計數
          if (payload && (payload.type === 'CONNECTED' || payload.type === 'CYCLE')) {
            reconnectAttempts = 0;
          }
          if (payload && payload.type === 'CYCLE') {
            // 後端安全結束連線以避免 Vercel 15s 逾時，主動以新 Ticket 平滑重新連線
            if (eventSource) {
              eventSource.close();
              eventSource = null;
            }
            if (typeof document !== 'undefined' && !document.hidden && authStore.isLoggedIn) {
              reconnectTimer = setTimeout(() => {
                reconnectTimer = null;
                if (!eventSource) startRealtimeSync();
              }, 1000);
            }
            return;
          }
          handleSyncEvent(payload);
        } catch {}
      };

      eventSource.onerror = (_err) => {
        // 連線異常或後端斷開時，進行乾淨清理與退避重連
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }

        // 若頁面已隱藏或已登出，不再排程重連
        if (typeof document !== 'undefined' && document.hidden) return;
        if (!authStore.isLoggedIn) return;

        // 指數退避重連機制 (3s -> 6s -> 12s -> 24s -> 最大 30s)
        reconnectAttempts++;
        const backoffDelay = Math.min(3000 * Math.pow(1.8, Math.min(reconnectAttempts - 1, 4)), 30000);

        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          if (!eventSource && authStore.isLoggedIn && (typeof document === 'undefined' || !document.hidden)) {
            startRealtimeSync();
          }
        }, backoffDelay);
      };
    } catch {
      if (generation !== syncGeneration) return;
    } finally {
      if (generation === syncGeneration) isSyncStarting = false;
    }

    // Polling fallback / background health sync (智慧頻率控制：放寬至 20 秒，僅在頁面可見時定期檢查未讀通知或備援同步)
    pollingTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) {
        return; // 背景閒置時不執行輪詢
      }
      if (activeProjectId.value) {
        if (eventSource && eventSource.readyState === EventSource.OPEN) {
          // SSE 運作正常時由即時推播事件更新，僅定期檢查未讀通知
          fetchNotifications();
        } else {
          // SSE 未就緒或斷線時才執行備援輪詢
          void refreshCurrentView().catch(() => {});
          fetchNotifications();
        }
      }
    }, 20000);
  }

  function stopRealtimeSync() {
    syncGeneration++;
    isSyncStarting = false;
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    if (pollingTimer) {
      if (shortSync) clearTimeout(pollingTimer);
      else clearInterval(pollingTimer);
      pollingTimer = null;
    }
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function handleSyncEvent(event: any) {
    if (!event || !event.type) return;

    if (event.type === 'TASK_MUTATED' || event.type === 'PROJECT_MUTATED') {
      if (event.action === 'leave' && event.updatedBy === authStore.currentUser?.id) {
        removeProjectMembership(event.projectId);
        return;
      }
      // 若該操作為當前使用者自身觸發（已在前端樂觀更新），則不重複全量請求
      if (event.updatedBy && authStore.currentUser && event.updatedBy === authStore.currentUser.id) {
        return;
      }
      if (event.action === 'leave') {
        api.invalidateGet('/api/projects');
        api.invalidateGet(`/api/projects/${event.projectId}`);
      } else {
        api.clearMemoryCache('/api/projects');
      }
      if (event.projectId === activeProjectId.value || !needsProjectDetails.value) {
        void refreshCurrentView().catch(() => {});
      }
    } else if (event.type === 'NOTIFICATION_CREATED') {
      if (event.targetUserId === authStore.currentUser?.id) {
        if (notifications.value.some(notification => notification.id === event.notification.id)) return;
        notifications.value.unshift(event.notification);
        uiStore.showToast(`🔔 ${event.notification.title}`, 'info');
      }
    }
  }

  return {
    projects,
    workspaceProjects,
    activeProjectId,
    activeProject: displayedProject,
    observation,
    observationQueryFor,
    notifications,
    isLoading,
    isProjectLoading,
    projectLoadError,
    pinnedProjectIds,
    toggleProjectPin,
    currentMember,
    isLeader,
    unreadNotificationCount,
    needsProjectDetails,
    refreshCurrentView,
    fetchProjects,
    fetchActiveProject,
    setActiveProject,
    createProject,
    updateProject,
    deleteProject,
    leaveProject,
    joinProject,
    resetProjectInviteCode,
    saveTask,
    deleteTask,
    moveTask,
    updateTaskWorklogs,
    saveTaskComment,
    deleteTaskComment,
    approveTaskReview,
    rejectTaskReview,
    savePhase,
    addGeneratedTasks,
    addGeneratedPhases,
    deletePhase,
    updateProjectMember,
    archiveProject,
    unarchiveProject,
    fetchNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    shortSync,
    resumeSync,
    startRealtimeSync,
    stopRealtimeSync,
    resetAll
  };
});
