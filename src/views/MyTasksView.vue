<template>
  <div class="view-container">

    <div v-if="projectStore.activeProject" class="my-tasks-container">
      <section v-for="group in personalGroups" :key="group.title" class="card personal-task-section">
        <h2>{{ group.title }} ({{ group.tasks.length }})</h2>
        <p v-if="!group.tasks.length" class="personal-task-empty">{{ group.empty }}</p>
        <ul v-else>
          <li v-for="task in group.tasks" :key="task.id">
            <button type="button" class="personal-task-row" @click="uiStore.openModal('modal-task-detail', task)">
              <span class="mono-metadata personal-task-code">{{ taskLabel(task.id) }}</span>
              <span>{{ task.title }}</span>
              <span class="mono-metadata personal-task-timing">{{ task.estimatedHours }} hr<template v-if="task.dueDate"> · {{ task.dueDate.slice(5).replace('-', '/') }}</template></span>
            </button>
          </li>
        </ul>
      </section>

      <ConversationGradePanel
        class="my-tasks-conversation-panel"
        :key="projectStore.activeProject.id"
        :project="projectStore.activeProject"
      />

    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import { taskLabel } from '../utils/task-label';
import ConversationGradePanel from '../components/dashboard/ConversationGradePanel.vue';

const authStore = useAuthStore();
const projectStore = useProjectStore();
const uiStore = useUiStore();

const currentUserId = computed(() => authStore.currentUser?.id);

const myActiveTasks = computed(() => {
  return (projectStore.activeProject?.tasks || []).filter(t =>
    t.assigneeId === currentUserId.value && (t.status === 'todo' || t.status === 'inprogress' || t.status === 'blocked')
  );
});

const mySubmittedReviews = computed(() => {
  return (projectStore.activeProject?.tasks || []).filter(t =>
    t.assigneeId === currentUserId.value && t.status === 'review'
  );
});

const othersPendingReviews = computed(() => {
  return (projectStore.activeProject?.tasks || []).filter(t =>
    t.assigneeId !== currentUserId.value && t.status === 'review'
  );
});

const personalGroups = computed(() => [
  { title: '我負責的任務', tasks: [...myActiveTasks.value, ...mySubmittedReviews.value], empty: '目前沒有你負責的待處理或待審核任務。' },
  { title: '等我審核的成果', tasks: othersPendingReviews.value, empty: '目前沒有等你審核的成果。' }
]);

</script>
