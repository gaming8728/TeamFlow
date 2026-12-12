<template>
  <div v-if="project" class="view-container">
    <div class="my-tasks-container">
      <div class="personal-task-column">
        <section class="personal-task-section" aria-labelledby="my-assigned-heading">
          <header class="personal-task-heading">
            <h2 id="my-assigned-heading">我負責的任務 <span class="badge badge-slate">{{ myTasks.length }}</span></h2>
            <span v-if="myTasks.length > 1">依截止時間排序</span>
          </header>
          <p v-if="!myTasks.length" class="card personal-task-empty">目前沒有你負責的待辦任務。</p>
          <ul v-else class="personal-task-list">
            <li v-for="task in myTasks" :key="task.id" class="card personal-task-card">
              <div class="personal-task-info">
                <div class="personal-task-context">
                  <span :class="['badge', TASK_STATUS_CONFIG[task.status].badgeClass]">
                    {{ task.status === 'todo' ? '待開始' : TASK_STATUS_CONFIG[task.status].label }}
                  </span>
                  <span>{{ project.phases.find(phase => phase.id === task.phaseId)?.title || '未指定分區' }}</span>
                </div>
                <h3>{{ task.title }}</h3>
                <ul class="personal-task-metadata">
                  <li><AppIcon name="event" /> <time v-if="task.dueDate" :datetime="task.dueDate">{{ task.dueDate }} 截止</time><span v-else>未設定截止日</span></li>
                  <li><AppIcon name="schedule" /> {{ task.actualHours ? '已花 ' + formatWorkDuration(task.actualHours) : '尚未紀錄時間' }}</li>
                  <li v-if="task.checklist?.length">
                    <AppIcon name="list_alt" /> 步驟 {{ task.checklist.filter(step => step.done).length }}/{{ task.checklist.length }}
                  </li>
                </ul>
              </div>
              <div class="personal-task-actions">
                <button type="button" class="btn btn-secondary btn-sm" @click="viewTask(task)">檢視詳情</button>
                <button v-if="!projectStore.observation && (task.status === 'todo' || task.status === 'inprogress')"
                  type="button" class="btn btn-primary btn-sm" :disabled="pendingTasks.has(task.id)" @click="advanceTask(task)">
                  {{ task.status === 'todo' ? '開始做' : project.requireReview === false ? '完成' : '提交審核' }}
                </button>
              </div>
            </li>
          </ul>
        </section>

        <section class="card personal-review-section" aria-labelledby="my-review-heading">
          <header class="personal-review-heading">
            <span class="conversation-panel-icon"><AppIcon name="list_alt" /></span>
            <div>
              <h2 id="my-review-heading">等我確認的組員成果 <span class="badge badge-slate">{{ pendingReviews.length }}</span></h2>
              <p v-if="!pendingReviews.length" class="personal-task-empty">目前沒有需要你確認的組員成果。</p>
            </div>
          </header>
          <ul v-if="pendingReviews.length" class="personal-review-list">
            <li v-for="task in pendingReviews" :key="task.id">
              <div>
                <strong>{{ task.title }}</strong>
                <span>{{ project.members.find(member => member.id === task.assigneeId)?.name || '組員' }}</span>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" @click="viewTask(task)">查看成果</button>
            </li>
          </ul>
        </section>
      </div>

      <ConversationGradePanel v-if="!projectStore.observation" :key="project.id" :project="project" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import { formatWorkDuration, TASK_STATUS_CONFIG, type Task } from '../types';
import AppIcon from '../components/common/AppIcon.vue';
import ConversationGradePanel from '../components/dashboard/ConversationGradePanel.vue';

const authStore = useAuthStore();
const projectStore = useProjectStore();
const uiStore = useUiStore();

const project = computed(() => projectStore.activeProject);
const currentUserId = computed(() => authStore.currentUser?.id);
const pendingTasks = reactive(new Set<string>());
const myTasks = computed(() => (project.value?.tasks || [])
  .filter(task => task.assigneeId === currentUserId.value && ['todo', 'inprogress', 'blocked', 'review'].includes(task.status))
  .sort((left, right) => (left.dueDate || '9999').localeCompare(right.dueDate || '9999')));

const pendingReviews = computed(() => (project.value?.tasks || []).filter(task =>
  task.status === 'review' && task.assigneeId !== currentUserId.value
  && !(task.reviews || []).some(review => review.reviewerId === currentUserId.value && review.result === 'approved')));

function viewTask(task: Task) {
  uiStore.openModal('modal-task-detail', task);
}

async function advanceTask(task: Task) {
  if (pendingTasks.has(task.id)) return;
  pendingTasks.add(task.id);
  try {
    await projectStore.moveTask(task.id, task.status === 'todo' ? 'inprogress' : 'review');
  } catch {
    // The store displays the error and restores the task if saving fails.
  } finally {
    pendingTasks.delete(task.id);
  }
}
</script>
