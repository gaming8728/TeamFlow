<template>
  <ModalWrapper name="modal-task-form" maxWidth="560px" :dismissible="!isSubmitting">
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

      <div class="student-form-row">
        <div class="form-group">
          <label for="task-form-assignee" class="form-label">誰負責？</label>
          <FormDropdown>
            <select id="task-form-assignee" v-model="form.assigneeId" class="form-select" :disabled="assigneeLocked"
              :aria-describedby="!isLeader ? 'task-form-assignee-hint' : undefined">
              <option :value="null">先不指定</option>
              <option
                v-for="member in assignableMembers"
                :key="member.id"
                :value="member.id"
              >{{ member.name }}
              </option>
            </select>
          </FormDropdown>
          <p v-if="!isLeader" id="task-form-assignee-hint" class="task-planning-note">
            {{ assigneeLocked ? '目前的分派由組長調整。' : '你可以接手未分派的任務，或釋回自己負責的任務。' }}
          </p>
        </div>
        <div class="form-group">
          <label for="task-form-due-date" class="form-label">截止日期（選填）</label>
          <input id="task-form-due-date" type="date" v-model="form.dueDate" class="form-input" />
        </div>
      </div>

      <div class="form-group">
        <label for="task-form-description" class="form-label">做到什麼算完成？（選填）</label>
        <textarea
          id="task-form-description"
          v-model="form.description"
          class="form-textarea"
          rows="2"
          placeholder="例如：整理三位同學的訪談內容，列出共同意見。"
        ></textarea>
      </div>

      <details class="student-form-options" :open="isEdit || !!uiStore.modalPayload?.status">
        <summary>任務設定（分區、優先度、預估時間、狀態）</summary>
        <div class="student-form-fields">
          <div class="student-form-row">
            <div class="form-group">
              <label for="task-form-phase" class="form-label">分區</label>
              <FormDropdown>
                <select id="task-form-phase" v-model="form.phaseId" class="form-select">
                  <option value="">未指定分區</option>
                  <option v-for="phase in projectStore.activeProject?.phases" :key="phase.id" :value="phase.id">
                    {{ phase.title }}
                  </option>
                </select>
              </FormDropdown>
            </div>
            <div class="form-group">
              <label for="task-form-priority" class="form-label">優先度</label>
              <FormDropdown>
                <select id="task-form-priority" v-model="form.priority" class="form-select">
                  <option value="urgent">緊急優先</option>
                  <option value="high">高優先度</option>
                  <option value="medium">中優先度</option>
                  <option value="low">低優先度</option>
                </select>
              </FormDropdown>
            </div>
          </div>
          <div class="student-form-row">
            <div class="form-group">
              <label for="task-form-hours" class="form-label">預估時間（小時）</label>
              <input id="task-form-hours" v-model.number="form.estimatedHours" type="number" class="form-input"
                min="1" max="120" required @invalid="revealTaskOptions" />
            </div>
            <div class="form-group">
              <label for="task-form-status" class="form-label">任務狀態</label>
              <FormDropdown>
                <select id="task-form-status" :value="effectiveStatus" class="form-select" @change="chooseStatus"
                  :aria-describedby="leaderStatusLocked ? 'task-form-leader-status-hint' : effectiveStatus === 'backlog' && form.assigneeId ? 'task-form-status-hint' : undefined">
                  <option value="backlog" :disabled="assigneeLocked">待分派</option>
                  <option value="todo">待處理</option>
                  <option value="inprogress" :disabled="leaderStatusLocked">進行中</option>
                  <option v-if="showReviewStatus" value="review" :disabled="leaderStatusLocked">待審核</option>
                  <option v-if="showDoneStatus" value="done">已完成</option>
                  <option value="blocked">暫停/需協助</option>
                </select>
              </FormDropdown>
              <p v-if="effectiveStatus === 'backlog' && form.assigneeId" id="task-form-status-hint" class="task-planning-note">
                「待分派」會清除負責人。若要保留指派，請改選「待處理」。
              </p>
              <p v-if="leaderStatusLocked" id="task-form-leader-status-hint" class="task-planning-note">
                組長可以調整負責人；「進行中」與「提審」由任務負責人操作。
              </p>
            </div>
          </div>
        </div>
      </details>

      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" :disabled="isSubmitting" @click="uiStore.closeModal()">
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
import FormDropdown from '../common/FormDropdown.vue';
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
const automaticStatus = ref(true);

const isEdit = computed(() => {
  return uiStore.activeModal === 'modal-task-form' && !!uiStore.modalPayload?.id;
});

const isLeader = computed(() => projectStore.isLeader);
const assigneeLocked = computed(() => !isLeader.value && !!form.value.expectedAssigneeId
  && form.value.expectedAssigneeId !== authStore.currentUser?.id);
const leaderStatusLocked = computed(() => isLeader.value && !!form.value.assigneeId
  && form.value.assigneeId !== authStore.currentUser?.id);
const initialStatus = computed<TaskStatusKey | undefined>(() => isEdit.value ? uiStore.modalPayload?.status : undefined);
const reviewRequired = computed(() => projectStore.activeProject?.requireReview !== false);
const showReviewStatus = computed(() => initialStatus.value === 'review' || (reviewRequired.value && initialStatus.value === 'inprogress'));
const showDoneStatus = computed(() => !reviewRequired.value || initialStatus.value === 'done');

const assignableMembers = computed(() => {
  const members = projectStore.activeProject?.members ?? [];
  if (isLeader.value) return members;
  const id = assigneeLocked.value ? form.value.expectedAssigneeId : authStore.currentUser?.id;
  return members.filter(member => member.id === id);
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

const effectiveStatus = computed<TaskStatusKey>(() =>
  automaticStatus.value ? (form.value.assigneeId ? 'todo' : 'backlog') : form.value.status
);

function chooseStatus(event: Event) {
  form.value.status = (event.currentTarget as HTMLSelectElement).value as TaskStatusKey;
  automaticStatus.value = false;
}

function revealTaskOptions(event: Event) {
  const options = (event.currentTarget as HTMLInputElement).closest('details');
  if (options) options.open = true;
}

watch(() => uiStore.activeModal, (modalName) => {
  if (modalName === 'modal-task-form') {
    const payload = uiStore.modalPayload as Partial<Task> | null;
    const defaultPhaseId = projectStore.activeProject?.phases[0]?.id || '';
    automaticStatus.value = !payload?.id && !payload?.status;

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
  if (!projectStore.activeProject || isSubmitting.value) return;
  const status = effectiveStatus.value;

  // 防呆：當任務狀態為進行中、待審核或已完成時，強制要求指派任務負責人
  const requiresAssignee = ['inprogress', 'review', 'done'].includes(status);
  if (requiresAssignee && !form.value.assigneeId) {
    uiStore.showToast('⚠️ 規則限制：「進行中」、「待審核」與「已完成」狀態的任務必須指派任務負責人！', 'warning');
    return;
  }

  isSubmitting.value = true;
  try {
    const taskData = {
      ...form.value,
      status,
      phaseId: form.value.phaseId || null
    };
    if (taskData.status === 'backlog' && !assigneeLocked.value) {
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

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  margin-top: 0.5rem;
}

</style>
