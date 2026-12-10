<template>
  <div class="view-container task-workspace-view">

    <div v-if="projectStore.activeProject" class="tasks-management-wrapper">
      <TaskStatusList :key="projectStore.activeProject.id" :project="projectStore.activeProject"
        :tasks="matchingTasks" :phase-groups="isPhaseView ? phaseGroups : undefined">
        <template #controls>
          <div class="task-tools-search task-mobile-search">
            <AppIcon name="search" />
            <input v-model="filterKeyword" type="search" class="form-input"
              aria-label="搜尋任務編號、標題或說明" placeholder="搜尋任務編號、標題或說明…" />
          </div>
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
                <FormDropdown>
                  <select v-model="filterMember" class="form-select" aria-label="依負責成員篩選">
                    <option value="all">所有負責成員</option>
                    <option v-for="member in projectStore.activeProject.members" :key="member.id" :value="member.id">
                      {{ member.name }}
                    </option>
                  </select>
                </FormDropdown>
                <FormDropdown>
                  <select v-model="filterPriority" class="form-select" aria-label="依優先度篩選">
                    <option value="all">所有優先度</option>
                    <option value="urgent">緊急優先</option>
                    <option value="high">高優先度</option>
                    <option value="medium">中優先度</option>
                    <option value="low">低優先度</option>
                  </select>
                </FormDropdown>
              </div>
              <div class="task-tools-footer">
                <div v-if="!projectStore.observation" class="task-tools-actions">
                  <button type="button" class="btn btn-secondary btn-sm"
                    @click="uiStore.openModal('modal-phase-form')">
                    <AppIcon name="folder_open" /> 新增分區
                  </button>
                </div>
                <FormDropdown class="task-tools-status">
                  <select v-model="filterStatus" class="form-select task-tools-status" aria-label="依任務狀態篩選">
                    <option value="all">所有任務狀態</option>
                    <option value="backlog">待分派</option>
                    <option value="todo">待處理</option>
                    <option value="inprogress">進行中</option>
                    <option value="review">待審核</option>
                    <option value="done">已完成</option>
                    <option value="blocked">暫停/需協助</option>
                  </select>
                </FormDropdown>
              </div>
              <details v-if="!projectStore.observation" :key="projectStore.activeProject.id" class="task-tools-planning">
                <summary>AI 規劃工具</summary>
                <div class="task-tools-planning-actions">
                  <button type="button" class="btn btn-secondary btn-sm" :disabled="isGenerating" @click="handleAIGeneratePhases">
                    產生分區建議
                  </button>
                  <button type="button" class="btn btn-secondary btn-sm" :disabled="isGenerating" @click="handleAIGenerateTasks()">
                    產生並新增任務
                  </button>
                </div>
              </details>
            </div>
          </section>
        </template>
        <template #before-groups>
          <div v-if="selectedPhase" class="task-phase-selection">
            <span>任務分區：<strong>{{ selectedPhase.title }}</strong></span>
            <RouterLink :to="{ name: 'Tasks', query: { ...route.query, phase: undefined } }" class="btn btn-secondary btn-sm">查看所有分區</RouterLink>
          </div>
        </template>

        <template #empty>
          <div v-if="isFiltering" class="empty-state card">
            <AppIcon name="search" class="empty-state-icon" />
            <h3>查無符合條件的任務</h3>
            <button type="button" class="btn btn-secondary" @click="resetFilters">清除搜尋與篩選</button>
          </div>
          <div v-else class="empty-state card">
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

              <div v-if="!projectStore.observation" class="task-phase-actions">
                <button
                  type="button"
                  class="btn btn-subtle btn-sm"
                  @click="uiStore.openModal('modal-task-form', { phaseId: group.key })"
                >
                  + 快速建立
                </button>
                <button
                  type="button"
                  class="btn btn-sm task-phase-generate"
                  title="用 AI 產生任務並直接加入此分區"
                  :disabled="isGenerating"
                  @click="handleAIGenerateTasks(group.phase)"
                >
                  產生並新增任務
                </button>
                <button
                  type="button"
                  class="btn btn-icon btn-sm"
                  title="編輯分區"
                  @click="uiStore.openModal('modal-phase-form', group.phase)"
                >
                  <AppIcon name="edit" />
                </button>
                <button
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
          <p class="task-phase-empty">此分區尚無任務。<template v-if="!projectStore.observation">可用「+ 快速建立」新增。</template></p>
        </template>
        <template v-if="isPhaseView && !projectStore.observation" #task-actions="{ task }">
          <TaskListActions :key="task.id" :task="task" @delete="handleDeleteTask" />
        </template>
      </TaskStatusList>
    </div>

    <!-- Empty Project Fallback (修復找不到專案時全空白跑版) -->
    <div v-else-if="projectStore.isProjectLoading" class="empty-state card" role="status">正在載入專題…</div>
    <div v-else-if="projectStore.projectLoadError && projectStore.activeProjectId" class="empty-state card">
      <p role="alert">{{ projectStore.projectLoadError }}</p>
      <button type="button" class="btn btn-secondary" @click="projectStore.setActiveProject(projectStore.activeProjectId)">重試</button>
    </div>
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

    <ModalWrapper name="modal-ai-phase-suggestions" :dismissible="!isSavingPhaseSuggestions" max-width="640px">
      <template #title>Gemini 分區建議</template>
      <form v-if="phaseDraft" id="ai-phase-draft" class="task-phase-draft" @submit.prevent="confirmPhaseSuggestions">
        <p>可修改名稱與目標，確認後才會新增到專題。</p>
        <fieldset v-for="(phase, index) in phaseDraft.phases" :key="phase.order" class="task-phase-draft-item"
          :disabled="isSavingPhaseSuggestions">
          <legend>分區 {{ index + 1 }}</legend>
          <label>
            <span class="form-label">分區名稱</span>
            <input v-model="phase.title" class="form-input" type="text" required :data-initial-focus="index === 0 || undefined" />
          </label>
          <label>
            <span class="form-label">分區目標</span>
            <textarea v-model="phase.goal" class="form-input" rows="2"></textarea>
          </label>
          <button v-if="phaseDraft.phases.length > 1" type="button" class="btn btn-secondary btn-sm task-phase-draft-remove"
            :aria-label="`移除草稿中的分區 ${index + 1}`" @click="phaseDraft.phases.splice(index, 1)">移除此分區</button>
        </fieldset>
        <p v-if="phaseDraftError" class="task-phase-draft-error" role="alert">{{ phaseDraftError }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-secondary" :disabled="isSavingPhaseSuggestions" @click="uiStore.closeModal()">取消</button>
        <button type="submit" form="ai-phase-draft" class="btn btn-primary"
          :disabled="isSavingPhaseSuggestions || !phaseDraft?.phases.length || !phaseDraft.phases.every(phase => phase.title.trim())">
          {{ isSavingPhaseSuggestions ? '新增中…' : '確認新增分區' }}
        </button>
      </template>
    </ModalWrapper>
  </div>
</template>

<script setup lang="ts">
import FormDropdown from '../components/common/FormDropdown.vue';
import { ref, computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useRoute, useRouter } from 'vue-router';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import { api, type GeneratedPhase } from '../api';
import type { Task, Phase } from '../types';
import ModalWrapper from '../components/modals/ModalWrapper.vue';
import AppIcon from '../components/common/AppIcon.vue';
import TaskListActions from '../components/tasks/TaskListActions.vue';
import TaskStatusList from '../components/tasks/TaskStatusList.vue';
import { taskLabel } from '../utils/task-label';

const projectStore = useProjectStore();
const uiStore = useUiStore();
const route = useRoute();
const router = useRouter();


const { taskSearch: filterKeyword } = storeToRefs(uiStore);
const toolsExpanded = ref(!window.matchMedia('(max-width: 900px)').matches);
const filterMember = ref('all');
const filterStatus = ref('all');
const filterPriority = ref('all');
watch(() => route.name === 'Tasks' && route.query.status, status => {
  if (route.name !== 'Tasks') return;
  filterStatus.value = status === 'review' ? 'review' : 'all';
  if (status === 'review') {
    filterKeyword.value = '';
    filterMember.value = 'all';
    filterPriority.value = 'all';
  }
}, { immediate: true });

function resetFilters() {
  filterKeyword.value = '';
  filterMember.value = 'all';
  filterStatus.value = 'all';
  filterPriority.value = 'all';
  if (route.query.status) void router.replace({ query: { ...route.query, status: undefined } });
}
const isGenerating = ref(false);
const phaseDraft = ref<{ projectId: string; phases: GeneratedPhase[] } | null>(null);
const phaseDraftError = ref('');
const isSavingPhaseSuggestions = ref(false);
const goalPhase = computed(() => uiStore.activeModal === 'modal-phase-goal' ? uiStore.modalPayload as Phase : null);

watch(() => uiStore.activeModal, modal => {
  if (modal === 'modal-ai-phase-suggestions') return;
  phaseDraft.value = null;
  phaseDraftError.value = '';
});

watch([() => projectStore.activeProject?.id, () => route.name], ([projectId, routeName]) => {
  if (uiStore.activeModal === 'modal-ai-phase-suggestions'
    && (phaseDraft.value?.projectId !== projectId || routeName !== 'Tasks')) uiStore.closeModal();
});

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

function changeGrouping(byPhase: boolean) {
  groupByPhase.value = byPhase;
  if (!byPhase && selectedPhase.value) void router.replace({ name: 'Tasks', query: { ...route.query, phase: undefined } });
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

  isGenerating.value = true;
  uiStore.showToast('Gemini 正在規劃階段分區…', 'info');
  try {
    const { source, phases } = await api.aiGeneratePhases(project.id);
    if (source !== 'gemini') throw new Error('伺服器未回報 Gemini 生成結果，請確認部署版本。');
    if (route.name !== 'Tasks' || projectStore.activeProject?.id !== project.id || uiStore.activeModal) return;
    phaseDraftError.value = '';
    phaseDraft.value = { projectId: project.id, phases: phases.map(phase => ({ ...phase })) };
    uiStore.openModal('modal-ai-phase-suggestions');
  } catch (error) {
    uiStore.showToast(error instanceof Error ? error.message : 'AI 分區生成失敗，請重試。', 'danger');
  } finally {
    isGenerating.value = false;
  }
}

async function confirmPhaseSuggestions() {
  const project = projectStore.activeProject;
  const draft = phaseDraft.value;
  if (!project || draft?.projectId !== project.id || isSavingPhaseSuggestions.value) return;
  const lastOrder = project.phases.reduce((max, phase) => Math.max(max, phase.order || 0), 0);
  const phases = draft.phases.map((phase, index) => ({
    title: phase.title.trim(), goal: phase.goal?.trim() ?? '', order: lastOrder + index + 1
  }));
  if (!phases.length || phases.some(phase => !phase.title)) return;

  isSavingPhaseSuggestions.value = true;
  phaseDraftError.value = '';
  try {
    await projectStore.addGeneratedPhases(project.id, phases);
    uiStore.showToast(`「${project.title}」已新增 ${phases.length} 個分區。`, 'success');
    if (phaseDraft.value === draft && uiStore.activeModal === 'modal-ai-phase-suggestions') {
      uiStore.closeModal();
      groupByPhase.value = true;
      if (selectedPhase.value) void router.replace({ name: 'Tasks' });
    }
  } catch (error) {
    if (phaseDraft.value === draft) phaseDraftError.value = error instanceof Error ? error.message : '操作失敗，請重試。';
  } finally {
    isSavingPhaseSuggestions.value = false;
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
