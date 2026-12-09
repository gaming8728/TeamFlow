<template>
  <div class="view-container task-workspace-view">
    <WorkspaceHeader />

    <div v-if="projectStore.activeProject" class="tasks-management-wrapper">
      <section v-if="showStarterTasks || showStarterInvite" class="card student-start" aria-labelledby="student-start-title">
        <h2 id="student-start-title">開始小組分工</h2>
        <div v-if="showStarterInvite" class="student-start-step">
          <div>
            <h3>邀請同學</h3>
            <p>把邀請連結貼到班群或傳給組員，大家就能加入同一個專題。</p>
          </div>
          <button type="button" class="btn btn-secondary" @click="copyStarterInvite">
            <AppIcon name="link" /> 複製邀請連結
          </button>
        </div>
        <div v-if="showStarterTasks" class="student-start-step">
          <div>
            <h3>新增第一個任務</h3>
            <p>先選一件要做的事，再填負責人和截止日。也可以用上方的「新增任務」自行填寫。</p>
          </div>
          <div class="student-starter-actions" role="group" aria-label="可套用的任務範例">
            <button v-for="task in starterTasks" :key="task.title" type="button" class="btn btn-secondary"
              @click="uiStore.openModal('modal-task-form', task)">
              <AppIcon name="add" /> {{ task.title }}
            </button>
          </div>
        </div>
      </section>
      <TaskStatusList :key="projectStore.activeProject.id" :project="projectStore.activeProject"
        :tasks="matchingTasks" :phase-groups="isPhaseView ? phaseGroups : undefined">
        <template #controls>
          <section class="task-view-tools" aria-label="篩選與規劃分區">
            <div class="task-tools-heading">
              <button type="button" class="text-action task-tools-disclosure" :aria-expanded="toolsExpanded"
                aria-controls="task-tools-content" @click="toolsExpanded = !toolsExpanded">
                <AppIcon :name="toolsExpanded ? 'expand_more' : 'chevron_right'" /> 篩選與規劃分區
              </button>
              <div class="segmented-control task-grouping-options" role="group" aria-label="任務分組方式">
                <button type="button" :aria-pressed="!isPhaseView" @click="changeGrouping(false)">依狀態</button>
                <button type="button" :aria-pressed="isPhaseView" @click="changeGrouping(true)">依分區</button>
              </div>
            </div>
            <div v-show="toolsExpanded" id="task-tools-content">
              <div class="task-tools-filters">
                <div class="task-tools-search">
                  <AppIcon name="search" />
                  <input v-model="filterKeyword" type="search" class="form-input"
                    aria-label="搜尋任務編號、標題或說明" placeholder="搜尋任務編號、標題或說明…" />
                </div>
                <select v-model="filterMember" class="form-select" aria-label="依負責成員篩選">
                  <option value="all">所有負責成員</option>
                  <option v-for="member in projectStore.activeProject.members" :key="member.id" :value="member.id">
                    {{ member.name }}
                  </option>
                </select>
                <select v-model="filterPriority" class="form-select" aria-label="依優先度篩選">
                  <option value="all">所有優先度</option>
                  <option value="urgent">緊急優先</option>
                  <option value="high">高優先度</option>
                  <option value="medium">中優先度</option>
                  <option value="low">低優先度</option>
                </select>
              </div>
              <div class="task-tools-footer">
                <div class="task-tools-actions">
                  <button type="button" class="btn btn-secondary btn-sm task-tools-ai" :disabled="isGenerating" @click="handleAIGeneratePhases">
                    <AppIcon name="auto_awesome" /> AI 規劃分區
                  </button>
                  <button type="button" class="btn btn-secondary btn-sm task-tools-ai" :disabled="isGenerating" @click="handleAIGenerateTasks()">
                    <AppIcon name="auto_awesome" /> AI 拆解任務
                  </button>
                  <button v-if="canManagePhases" type="button" class="btn btn-secondary btn-sm"
                    @click="uiStore.openModal('modal-phase-form')">
                    <AppIcon name="folder_open" /> 新增分區
                  </button>
                </div>
                <select v-model="filterStatus" class="form-select task-tools-status" aria-label="依任務狀態篩選">
                  <option value="all">所有任務狀態</option>
                  <option value="backlog">待分派</option>
                  <option value="todo">待處理</option>
                  <option value="inprogress">進行中</option>
                  <option value="review">待審核</option>
                  <option value="done">已完成</option>
                  <option value="blocked">暫停/需協助</option>
                </select>
              </div>
              <p class="task-planning-note">AI 幫忙整理分區和任務，組員可以一起確認內容，再安排負責人。</p>
            </div>
          </section>
        </template>
        <template #before-groups>
          <div v-if="selectedPhase" class="task-phase-selection">
            <span>任務分區：<strong>{{ selectedPhase.title }}</strong></span>
            <RouterLink :to="{ name: 'Tasks' }" class="btn btn-secondary btn-sm">查看所有分區</RouterLink>
          </div>
        </template>

        <template #empty>
          <div v-if="isFiltering" class="empty-state card">
            <AppIcon name="search" class="empty-state-icon" />
            <h3>查無符合條件的任務</h3>
            <p>試試清除搜尋文字或調整篩選條件。</p>
          </div>
          <div v-else-if="!showStarterTasks" class="empty-state card">
            <h3>這裡還沒有任務</h3>
          </div>
        </template>

        <template v-if="isPhaseView" #group-header="{ group }">
          <header v-if="group.phase" class="task-phase-heading">
            <div class="task-phase-heading-row">
              <div class="task-phase-title">
                <h2>
                  <button type="button" class="phase-toggle text-action" :aria-expanded="!group.collapsed" @click="togglePhaseCollapse(group.key)">
                    <AppIcon :name="group.collapsed ? 'chevron_right' : 'expand_more'" />
                    <strong>{{ group.label }}</strong>
                    <span class="mono-metadata">
                      {{ isFiltering ? `${group.tasks.length} / ${group.totalTasks}` : group.tasks.length }}
                    </span>
                  </button>
                </h2>
                <button type="button" class="btn btn-icon task-phase-info"
                  :aria-label="`查看「${group.label}」的分區目標`" aria-haspopup="dialog" title="查看分區目標"
                  @click="uiStore.openModal('modal-phase-goal', group.phase)">
                  <AppIcon name="info" />
                </button>
              </div>

              <div class="task-phase-actions">
                <!-- 為目前的分區生成任務 -->
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  title="用 AI 拆解此分區的任務"
                  :disabled="isGenerating"
                  @click="handleAIGenerateTasks(group.phase)"
                >
                  <AppIcon name="auto_awesome" /> AI 拆解任務
                </button>
                <button
                  type="button"
                  class="btn btn-subtle btn-sm"
                  @click="uiStore.openModal('modal-task-form', { phaseId: group.key })"
                >
                  + 快速建立
                </button>
                <button
                  v-if="projectStore.isLeader"
                  type="button"
                  class="btn btn-icon btn-sm"
                  title="編輯分區"
                  @click="uiStore.openModal('modal-phase-form', group.phase)"
                >
                  <AppIcon name="edit" />
                </button>
                <button
                  v-if="projectStore.isLeader"
                  type="button"
                  class="btn btn-icon btn-sm"
                  title="刪除分區"
                  @click="handleDeletePhase(group.phase)"
                >
                  <AppIcon name="delete" />
                </button>
              </div>
            </div>

          </header>
          <header v-else class="status-task-group-heading">
            <AppIcon name="push_pin" />
            <h2>{{ group.label }}</h2>
            <span class="mono-metadata">{{ group.tasks.length }}</span>
          </header>
        </template>
        <template #empty-group>
          <p class="task-phase-empty">此分區尚無任務，可用「+ 快速建立」新增。</p>
        </template>
        <template v-if="isPhaseView" #task-actions="{ task }">
          <TaskListActions :key="task.id" :task="task" @delete="handleDeleteTask" />
        </template>
      </TaskStatusList>
    </div>

    <!-- Empty Project Fallback (修復找不到專案時全空白跑版) -->
    <div v-else class="empty-state card" style="margin-top: 1rem; text-align: center; padding: 2.5rem 1.5rem;">
      <div style="font-size: 2.5rem; margin-bottom: 0.5rem;"><AppIcon name="folder_open" /></div>
      <h3 style="font-size: 1.15rem; font-weight: 600; margin-bottom: 0.5rem;">尚未選擇專案</h3>
      <p style="color: var(--text-muted); font-size: 0.9rem; margin-bottom: 1.25rem;">
        請先到「我的專題」選擇或建立專題，再查看分區和任務。
      </p>
      <router-link to="/projects" class="btn btn-primary">前往我的專題</router-link>
    </div>

    <ModalWrapper name="modal-phase-goal" max-width="480px">
      <template #title>分區目標</template>
      <div v-if="goalPhase" class="task-phase-goal">
        <h2>{{ goalPhase.title }}</h2>
        <p>{{ goalPhase.goal?.trim() || '此分區尚未設定目標。' }}</p>
      </div>
    </ModalWrapper>

    <ModalWrapper name="modal-ai-phase-suggestions">
      <template #title>Gemini 分區建議</template>
      <p>分區需由組長新增到專案。</p>
      <ol>
        <li v-for="phase in phaseSuggestions" :key="phase.order">
          <strong>{{ phase.title }}</strong>
          <p>{{ phase.goal }}</p>
        </li>
      </ol>
    </ModalWrapper>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import { useRoute, useRouter } from 'vue-router';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import { api, type GeneratedPhase } from '../api';
import type { Task, Phase } from '../types';
import WorkspaceHeader from '../components/layout/WorkspaceHeader.vue';
import ModalWrapper from '../components/modals/ModalWrapper.vue';
import AppIcon from '../components/common/AppIcon.vue';
import TaskListActions from '../components/tasks/TaskListActions.vue';
import TaskStatusList from '../components/tasks/TaskStatusList.vue';
import { taskLabel } from '../utils/task-label';
import { projectInviteLink } from '../utils/project-invite';

const projectStore = useProjectStore();
const uiStore = useUiStore();
const route = useRoute();
const router = useRouter();


const { taskSearch: filterKeyword } = storeToRefs(uiStore);
const toolsExpanded = ref(true);
const filterMember = ref('all');
const filterStatus = ref('all');
const filterPriority = ref('all');
const isGenerating = ref(false);
const phaseSuggestions = ref<GeneratedPhase[]>([]);
const goalPhase = computed(() => uiStore.activeModal === 'modal-phase-goal' ? uiStore.modalPayload as Phase : null);
const canManagePhases = computed(() => projectStore.activeProject?.canManagePhases ?? projectStore.isLeader);

const isFiltering = computed(() => {
  return !!filterKeyword.value.trim() || filterMember.value !== 'all' || filterStatus.value !== 'all' || filterPriority.value !== 'all';
});

const collapsedPhases = ref(new Set<string>());
const groupByPhase = ref(true);

const sortedPhases = computed(() => {
  return [...(projectStore.activeProject?.phases || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
});

const selectedPhase = computed(() => sortedPhases.value.find(phase => phase.id === route.query.phase));
const visiblePhases = computed(() => selectedPhase.value ? [selectedPhase.value] : sortedPhases.value);
const isPhaseView = computed(() => groupByPhase.value || !!selectedPhase.value);
const showStarterTasks = computed(() =>
  projectStore.activeProject?.status === 'active' && !projectStore.activeProject.tasks.length
  && !selectedPhase.value && !isFiltering.value
);
const showStarterInvite = computed(() => {
  const project = projectStore.activeProject;
  return project?.status === 'active' && projectStore.isLeader && project.members.length === 1
    && !!project.inviteCode && !selectedPhase.value && !isFiltering.value;
});
const starterTasks = [
  { title: '找資料', description: '整理和主題有關的資料，記下來源並分享給組員。' },
  { title: '完成初稿', description: '先完成負責的簡報、報告或作品初稿，讓組員可以一起看。' },
  { title: '交件前檢查', description: '對照老師的要求，確認內容、格式和交件方式。' }
];

async function copyStarterInvite() {
  const code = projectStore.activeProject?.inviteCode;
  if (!code) return;
  try {
    await navigator.clipboard.writeText(projectInviteLink(router.resolve({ name: 'Projects' }).href, code));
    uiStore.showToast('已複製邀請連結。', 'success');
  } catch {
    uiStore.showToast('無法複製連結，請到「專題設定」查看邀請碼。', 'warning');
  }
}

function changeGrouping(byPhase: boolean) {
  groupByPhase.value = byPhase;
  if (!byPhase && selectedPhase.value) void router.replace({ name: 'Tasks' });
}

function togglePhaseCollapse(phaseId: string) {
  if (collapsedPhases.value.has(phaseId)) {
    collapsedPhases.value.delete(phaseId);
  } else {
    collapsedPhases.value.add(phaseId);
  }
}

function getPhaseTasks(phaseId: string): Task[] {
  return (projectStore.activeProject?.tasks || []).filter(t => t.phaseId === phaseId);
}

const matchingTasks = computed(() => {
  const keyword = filterKeyword.value.trim().toLowerCase();
  const tasks = projectStore.activeProject?.tasks ?? [];
  return tasks.filter(task =>
    (!selectedPhase.value || task.phaseId === selectedPhase.value.id) &&
    (!keyword || [task.title, task.description, task.id, taskLabel(task.id)].some(value => value?.toLowerCase().includes(keyword))) &&
    (filterMember.value === 'all' || [task.assigneeId, task.collaboratorId].includes(filterMember.value)) &&
    (filterStatus.value === 'all' || task.status === filterStatus.value) &&
    (filterPriority.value === 'all' || task.priority === filterPriority.value)
  );
});

const phaseGroups = computed(() => {
  const groups = visiblePhases.value.map(phase => ({
    key: phase.id,
    label: phase.title,
    phase,
    tasks: matchingTasks.value.filter(task => task.phaseId === phase.id),
    totalTasks: getPhaseTasks(phase.id).length,
    collapsed: collapsedPhases.value.has(phase.id)
  })).filter(group => group.tasks.length > 0 || !isFiltering.value);
  const unphased = matchingTasks.value.filter(task => !task.phaseId);
  return unphased.length ? [...groups, { key: 'unphased', label: '未指定分區任務', tasks: unphased }] : groups;
});

async function handleDeletePhase(phase?: Phase) {
  if (!phase) return;
  const count = (projectStore.activeProject?.tasks || []).filter(t => t.phaseId === phase.id).length;
  let confirmMsg = `確定要刪除階段分區「${phase.title}」嗎？`;
  if (count > 0) {
    confirmMsg = `刪除分區時會一併刪除其中的 ${count} 個任務，請問是否確認刪除？`;
  }
  if (confirm(confirmMsg)) {
    await projectStore.deletePhase(phase.id);
  }
}

async function handleDeleteTask(task: Task) {
  if (confirm(`確定要刪除任務「${task.title}」嗎？`)) {
    await projectStore.deleteTask(task.id);
  }
}

async function handleAIGeneratePhases() {
  const project = projectStore.activeProject;
  if (!project || isGenerating.value) return;
  const canSave = canManagePhases.value;

  isGenerating.value = true;
  uiStore.showToast('Gemini 正在規劃階段分區…', 'info');
  try {
    const { source, phases } = await api.aiGeneratePhases(project.id);
    if (source !== 'gemini') throw new Error('伺服器未回報 Gemini 生成結果，請確認部署版本。');
    if (!canSave) {
      if (projectStore.activeProject?.id === project.id) {
        phaseSuggestions.value = phases;
        uiStore.openModal('modal-ai-phase-suggestions');
      }
      return;
    }
    await projectStore.addGeneratedPhases(project.id, phases);
    uiStore.showToast(`「${project.title}」已新增 ${phases.length} 個 AI 分區。`, 'success');
  } catch (error) {
    uiStore.showToast(error instanceof Error ? error.message : 'AI 分區生成失敗，請重試。', 'danger');
  } finally {
    isGenerating.value = false;
  }
}

async function handleAIGenerateTasks(phase?: Phase) {
  const project = projectStore.activeProject;
  if (!project || isGenerating.value) return;
  if (!project.phases.length) {
    uiStore.showToast('請先建立分區，再使用 AI 規劃任務。', 'warning');
    return;
  }

  const target = phase?.title || project.title;
  isGenerating.value = true;
  uiStore.showToast(`Gemini 正在為「${target}」規劃任務…`, 'info');
  try {
    const { source, tasks } = await api.aiGenerateTasks(project.id, phase?.id);
    if (source !== 'gemini') throw new Error('伺服器未回報 Gemini 生成結果，請確認部署版本。');
    await projectStore.addGeneratedTasks(project.id, tasks);
    uiStore.showToast(`「${target}」已新增 ${tasks.length} 項 AI 任務。`, 'success');
  } catch (error) {
    uiStore.showToast(error instanceof Error ? error.message : 'AI 任務生成失敗，請重試。', 'danger');
  } finally {
    isGenerating.value = false;
  }
}
</script>
