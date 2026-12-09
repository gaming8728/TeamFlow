<template>
  <ModalWrapper name="modal-task-form" maxWidth="560px">
    <template #title>
      <span>{{ isEdit ? '編輯任務' : '+ 新增任務' }}</span>
    </template>

    <form @submit.prevent="handleSubmit" class="task-form">
      <div class="form-group">
        <label for="task-form-title" class="form-label">任務名稱 *</label>
        <input
          id="task-form-title"
          data-initial-focus
          type="text"
          v-model="form.title"
          class="form-input"
          required
          placeholder="例如：整理訪談結果"
        />
      </div>

      <div class="form-row">
        <div class="form-group" style="flex: 1;">
          <label for="task-form-phase" class="form-label">所屬階段分區</label>
          <select id="task-form-phase" v-model="form.phaseId" class="form-select">
            <option :value="''">（未指定分區 / 核心任務）</option>
            <option
              v-for="phase in projectStore.activeProject?.phases"
              :key="phase.id"
              :value="phase.id"
            >{{ phase.title }}
            </option>
          </select>
        </div>

        <div class="form-group" style="flex: 1;">
          <label for="task-form-priority" class="form-label">優先度</label>
          <select id="task-form-priority" v-model="form.priority" class="form-select">
            <option value="urgent">緊急優先</option>
            <option value="high">高優先度</option>
            <option value="medium">中優先度</option>
            <option value="low">低優先度</option>
          </select>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group" style="flex: 1;">
          <label for="task-form-assignee" class="form-label">任務負責人</label>
          <select id="task-form-assignee" v-model="form.assigneeId" class="form-select">
            <option :value="null">（未指派 / 待分派）</option>
            <option
              v-for="member in assignableMembers"
              :key="member.id"
              :value="member.id"
            >{{ member.name }}
            </option>
          </select>
          <span v-if="!isLeader" style="font-size: 0.7rem; color: var(--text-muted); display: block; margin-top: 0.25rem;">
            你可以自己接手或暫不指派。如需分配給其他組員，請和組長確認。
          </span>
        </div>

        <div class="form-group" style="flex: 1;">
          <label for="task-form-hours" class="form-label">預估工時 (hr)</label>
          <input
            id="task-form-hours"
            type="number"
            v-model.number="form.estimatedHours"
            class="form-input"
            min="1"
            max="120"
            required
          />
        </div>
      </div>

      <div class="form-row">
        <div class="form-group" style="flex: 1;">
          <label for="task-form-due-date" class="form-label">截止日期</label>
          <input id="task-form-due-date" type="date" v-model="form.dueDate" class="form-input" />
        </div>
        <div class="form-group" style="flex: 1;">
          <label for="task-form-status" class="form-label">任務狀態</label>
          <select id="task-form-status" v-model="form.status" class="form-select"
            :aria-describedby="form.status === 'backlog' && form.assigneeId ? 'task-form-status-hint' : undefined">
            <option value="backlog">待分派</option>
            <option value="todo">待處理</option>
            <option value="inprogress">進行中</option>
            <option v-if="showReviewStatus" value="review">待審核</option>
            <option v-if="showDoneStatus" value="done">已完成</option>
            <option value="blocked">暫停/需協助</option>
          </select>
          <p v-if="form.status === 'backlog' && form.assigneeId" id="task-form-status-hint" class="task-planning-note">
            「待分派」會清除負責人。若要保留指派，請改選「待處理」。
          </p>
        </div>
      </div>

      <div class="form-group">
        <label for="task-form-description" class="form-label">任務說明與完成條件</label>
        <textarea
          id="task-form-description"
          v-model="form.description"
          class="form-textarea"
          rows="3"
          placeholder="例如：整理三位同學的訪談內容，列出共同意見。"
        ></textarea>
      </div>

      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" @click="uiStore.closeModal()">
          取消
        </button>
        <button type="submit" class="btn btn-primary" :disabled="isSubmitting">
          {{ isSubmitting ? '儲存中...' : (isEdit ? '儲存變更' : '建立任務') }}
        </button>
      </div>
    </form>
  </ModalWrapper>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useAuthStore } from '../../stores/auth';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import type { Task, TaskPriorityKey, TaskStatusKey } from '../../types';
import ModalWrapper from './ModalWrapper.vue';

const authStore = useAuthStore();
const projectStore = useProjectStore();
const uiStore = useUiStore();

const isSubmitting = ref(false);

const isEdit = computed(() => {
  return uiStore.activeModal === 'modal-task-form' && !!uiStore.modalPayload?.id;
});

const isLeader = computed(() => projectStore.isLeader);
const initialStatus = computed<TaskStatusKey | undefined>(() => isEdit.value ? uiStore.modalPayload?.status : undefined);
const reviewRequired = computed(() => projectStore.activeProject?.requireReview !== false);
const showReviewStatus = computed(() => initialStatus.value === 'review' || (reviewRequired.value && initialStatus.value === 'inprogress'));
const showDoneStatus = computed(() => !reviewRequired.value || initialStatus.value === 'done');

const assignableMembers = computed(() => {
  if (isLeader.value) {
    return projectStore.activeProject?.members || [];
  }
  // 一般組員僅能選擇自己（自我接手）
  return (projectStore.activeProject?.members || []).filter(m => m.id === authStore.currentUser?.id);
});

interface TaskFormState {
  id?: string;
  expectedAssigneeId?: string | null;
  title: string;
  phaseId: string;
  assigneeId: string | null;
  priority: TaskPriorityKey;
  status: TaskStatusKey;
  estimatedHours: number;
  dueDate: string;
  description: string;
}

const form = ref<TaskFormState>({
  title: '',
  phaseId: '',
  assigneeId: null,
  priority: 'medium',
  status: 'backlog',
  estimatedHours: 4,
  dueDate: '',
  description: ''
});

watch(() => uiStore.activeModal, (modalName) => {
  if (modalName === 'modal-task-form') {
    const payload = uiStore.modalPayload as Partial<Task> | null;
    const defaultPhaseId = projectStore.activeProject?.phases[0]?.id || '';

    if (payload && payload.id) {
      form.value = {
        id: payload.id,
        expectedAssigneeId: payload.assigneeId || null,
        title: payload.title || '',
        phaseId: payload.phaseId ?? '',
        assigneeId: payload.assigneeId || null,
        priority: payload.priority || 'medium',
        status: payload.status || 'todo',
        estimatedHours: payload.estimatedHours || 4,
        dueDate: payload.dueDate || '',
        description: payload.description || ''
      };
    } else {
      form.value = {
        title: '',
        phaseId: payload?.phaseId || defaultPhaseId,
        assigneeId: null,
        priority: 'medium',
        status: payload?.status || 'backlog',
        estimatedHours: 4,
        dueDate: '',
        description: ''
      };
    }
  }
});

async function handleSubmit() {
  if (!projectStore.activeProject) return;

  // 防呆：當任務狀態為進行中、待審核或已完成時，強制要求指派任務負責人
  const requiresAssignee = ['inprogress', 'review', 'done'].includes(form.value.status);
  if (requiresAssignee && !form.value.assigneeId) {
    uiStore.showToast('⚠️ 規則限制：「進行中」、「待審核」與「已完成」狀態的任務必須指派任務負責人！', 'warning');
    return;
  }

  isSubmitting.value = true;
  try {
    const taskData = {
      ...form.value,
      phaseId: form.value.phaseId || null
    };
    if (taskData.status === 'backlog') {
      taskData.assigneeId = null;
    }
    await projectStore.saveTask(taskData);
    uiStore.showToast(isEdit.value ? '任務已成功更新！' : '任務建立成功！✨', 'success');
    uiStore.closeModal();
  } catch (err: any) {
    uiStore.showToast('操作失敗：' + err.message, 'danger');
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<style scoped>
.task-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.form-row {
  display: flex;
  gap: 0.85rem;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  margin-top: 0.5rem;
}

@media (max-width: 640px) {
  .form-row {
    flex-direction: column;
    gap: 0.85rem;
  }
}
</style>
