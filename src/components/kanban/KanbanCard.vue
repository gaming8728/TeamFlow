<template>
  <div
    class="kanban-card"
    :class="{ 'pulse-stuck': task.status === 'blocked' }"
    :draggable="!projectStore.observation"
    @dragstart="handleDragStart"
    @dragend="handleDragEnd"
    @click="handleClick"
  >
    <div class="kanban-card-meta">
      <span :class="['badge', priorityConfig.badgeClass]" style="font-size: 0.7rem;">
        {{ priorityConfig.label }}優先度
      </span>
      <span style="font-size: 0.75rem; color: var(--text-muted);">
        <AppIcon name="schedule" /> {{ task.estimatedHours || 2 }} hr
      </span>
    </div>

    <button type="button" class="kanban-card-title" @click.stop="handleClick">
      {{ task.title }}
    </button>

    <div v-if="task.status === 'blocked' && task.blocker" class="kanban-blocker-tag">
      <span><AppIcon name="warning" /></span>
      <div style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
        {{ task.blocker.reason }}
      </div>
    </div>

    <div class="kanban-card-footer">
      <!-- Assignee / Collaborator avatars -->
      <div style="display: flex; align-items: center; gap: 0.35rem;">
        <template v-if="assignee">
          <UserAvatar
            :name="assignee.name"
            :avatar-url="assignee.avatar"
            :avatar-color="assignee.avatarColor || '#6B8F77'"
            size="sm"
            :title="`主責人：${assignee.name}`"
          />
        </template>
        <span v-else class="badge badge-slate" style="font-size: 0.65rem;">無主責人</span>

        <template v-if="collaborator">
          <UserAvatar
            :name="collaborator.name"
            :avatar-url="collaborator.avatar"
            :avatar-color="collaborator.avatarColor || '#687E96'"
            size="sm"
            style="opacity: 0.85;"
            :title="`協作者：${collaborator.name}`"
          />
        </template>
      </div>

      <!-- Checklist & due badge -->
      <div style="display: flex; align-items: center; gap: 0.35rem;" @click.stop>
        <span
          v-if="checklistTotal > 0"
          style="font-size: 0.725rem; color: var(--text-muted); margin-right: 0.2rem;"
        >
          <AppIcon name="checklist" /> {{ checklistDone }}/{{ checklistTotal }}
        </span>

        <!-- Review progress badge -->
        <span
          v-if="task.status === 'review' && reviewProgress && reviewProgress.total > 0"
          class="badge badge-slate"
          style="font-size: 0.65rem; padding: 0.15rem 0.35rem;"
          :title="`審核進度：${reviewProgress.approved}/${reviewProgress.total} 人已通過`"
        >
          <AppIcon name="group" /> 審核 {{ reviewProgress.approved }}/{{ reviewProgress.total }}
        </span>

        <template v-if="!projectStore.observation">
        <!-- Quick lifecycle buttons -->
        <button
          v-if="task.status === 'backlog'"
          type="button"
          class="btn btn-primary btn-sm btn-quick"
          @click="projectStore.moveTask(task.id, 'todo')"
        >
          <AppIcon name="person_add" /> 接手
        </button>
        <button
          v-else-if="task.status === 'todo'"
          type="button"
          class="btn btn-primary btn-sm btn-quick"
          style="background-color: var(--color-apricot-dark);"
          @click="projectStore.moveTask(task.id, 'inprogress')"
        >
          <AppIcon name="play_arrow" /> 開始
        </button>
        <button
          v-else-if="task.status === 'inprogress'"
          type="button"
          class="btn btn-secondary btn-sm btn-quick"
          @click="projectStore.moveTask(task.id, 'review')"
        >
          {{ projectStore.activeProject?.requireReview === false ? '完成' : '提審' }}
        </button>
        <template v-else-if="task.status === 'review'">
          <button
            v-if="task.assigneeId === currentUserId"
            type="button"
            class="btn btn-sm btn-quick"
            disabled
            style="opacity: 0.65; cursor: not-allowed; background-color: var(--color-slate-light); color: var(--text-muted);"
            title="您是本任務主責人，依規定不可自審自批，請等待其他組員審核"
          >
            <AppIcon name="hourglass_empty" /> 待他人審核
          </button>
          <button
            v-else
            type="button"
            class="btn btn-primary btn-sm btn-quick"
            style="background-color: var(--color-sage-dark);"
            title="審查通過結案"
            @click="handleQuickApprove"
          >
            <AppIcon name="check" /> 審核通過
          </button>
        </template>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import AppIcon from '../common/AppIcon.vue';
import { computed } from 'vue';
import { useAuthStore } from '../../stores/auth';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import { TASK_PRIORITY_CONFIG, type Task } from '../../types';
import UserAvatar from '../common/UserAvatar.vue';

const props = defineProps<{
  task: Task;
}>();

const authStore = useAuthStore();
const projectStore = useProjectStore();
const uiStore = useUiStore();

const priorityConfig = computed(() => {
  return TASK_PRIORITY_CONFIG[props.task.priority] || TASK_PRIORITY_CONFIG.medium;
});

const assignee = computed(() => {
  if (!props.task.assigneeId) return null;
  const found = projectStore.activeProject?.members.find(m => m.id === props.task.assigneeId);
  if (found) return found;
  return {
    id: props.task.assigneeId,
    name: props.task.assigneeId,
    avatarColor: '#8E9AAF',
    avatar: null
  };
});

const collaborator = computed(() => {
  if (!props.task.collaboratorId) return null;
  const found = projectStore.activeProject?.members.find(m => m.id === props.task.collaboratorId);
  if (found) return found;
  return {
    id: props.task.collaboratorId,
    name: props.task.collaboratorId,
    avatarColor: '#8E9AAF',
    avatar: null
  };
});

const checklistTotal = computed(() => props.task.checklist?.length || 0);
const checklistDone = computed(() => props.task.checklist?.filter(c => c.done).length || 0);

const reviewProgress = computed(() => {
  if (props.task.status !== 'review') return null;
  const currentMembers = projectStore.activeProject?.members || [];
  const otherMembers = currentMembers.filter(m => m.id !== props.task.assigneeId);
  const approvedReviewerIds = new Set(
    (props.task.reviews || [])
      .filter(r => r.result === 'approved')
      .map(r => r.reviewerId)
  );
  const approved = otherMembers.filter(m => approvedReviewerIds.has(m.id)).length;
  return { approved, total: otherMembers.length };
});

const currentUserId = computed(() => authStore.currentUser?.id);

function handleClick() {
  uiStore.openModal('modal-task-detail', props.task);
}

async function handleQuickApprove() {
  await projectStore.approveTaskReview(props.task.id);
}

function handleDragStart(e: DragEvent) {
  (window as any).__draggingTaskId = props.task.id;
  if (e.dataTransfer) {
    e.dataTransfer.setData('text/plain', props.task.id);
    e.dataTransfer.effectAllowed = 'move';
  }
  (e.target as HTMLElement).classList.add('is-dragging');
}

function handleDragEnd(e: DragEvent) {
  (window as any).__draggingTaskId = null;
  (e.target as HTMLElement).classList.remove('is-dragging');
}
</script>

<style scoped>
.btn-quick {
  font-size: 0.72rem;
  padding: 0.2rem 0.5rem;
}
</style>
