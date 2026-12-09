<template>
  <div class="task-list-actions">
    <button v-if="task.status === 'backlog'" type="button" class="btn btn-primary btn-sm" :disabled="isMoving" @click="moveTask('todo')">接手</button>
    <button v-else-if="task.status === 'todo'" type="button" class="btn btn-secondary btn-sm" :disabled="isMoving" @click="moveTask('inprogress')">開始</button>
    <button v-else-if="task.status === 'inprogress'" type="button" class="btn btn-secondary btn-sm" :disabled="isMoving" @click="moveTask('review')">
      {{ projectStore.activeProject?.requireReview === false ? '完成' : '提審' }}
    </button>
    <template v-else-if="task.status === 'review'">
      <span v-if="isAssignee" class="badge badge-slate" title="主責人需等待其他組員審核">待他人審核</span>
      <button v-else type="button" class="btn btn-primary btn-sm" :disabled="isMoving" @click="projectStore.approveTaskReview(task.id)">審核通過</button>
    </template>
    <button type="button" class="btn btn-icon" aria-label="編輯任務" title="編輯任務" :disabled="isMoving"
      @click="uiStore.openModal('modal-task-form', task)"><AppIcon name="edit" /></button>
    <button type="button" class="btn btn-icon task-delete-button"
      aria-label="刪除任務" title="刪除任務" :disabled="isMoving" @click="emit('delete', task)"><AppIcon name="delete" /></button>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useAuthStore } from '../../stores/auth';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import type { Task } from '../../types';
import AppIcon from '../common/AppIcon.vue';

const { task } = defineProps<{ task: Task }>();
const emit = defineEmits<{ delete: [task: Task] }>();
const authStore = useAuthStore();
const projectStore = useProjectStore();
const uiStore = useUiStore();
const isMoving = ref(false);
const isAssignee = computed(() => task.assigneeId === authStore.currentUser?.id);

async function moveTask(status: Task['status']) {
  isMoving.value = true;
  try {
    await projectStore.moveTask(task.id, status);
  } catch {
    // The store restores the task and shows the API error.
  } finally {
    isMoving.value = false;
  }
}
</script>
