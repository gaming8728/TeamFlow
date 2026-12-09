<template>
  <div class="view-container school-project-view">
    <div class="school-heading">
      <RouterLink class="btn btn-secondary btn-sm" :to="{ name: 'Schools', query: { class: classId } }">
        <AppIcon name="arrow_back" /> 返回班級
      </RouterLink>
      <button class="btn btn-secondary btn-sm" type="button" :disabled="loading" @click="refresh++">更新</button>
    </div>

    <div v-if="loading" class="class-empty" role="status">載入班級專題中…</div>
    <div v-else-if="error" class="class-empty" role="alert">{{ error }}</div>
    <template v-else-if="project">
      <header class="school-class-banner school-project-banner">
        <span class="class-icon class-icon-large"><AppIcon name="folder_open" /></span>
        <div>
          <p>{{ project.className }}</p>
          <h1>{{ project.title }}</h1>
          <div class="class-project-alerts">
            <span class="badge badge-slate">{{ projectStatus }}</span>
            <span v-if="project.dueDate" class="class-meta">{{ project.dueDate }} 截止</span>
          </div>
        </div>
      </header>

      <div class="school-project-content">
        <section class="card school-card" aria-labelledby="class-project-overview">
          <h2 id="class-project-overview">專題進度</h2>
          <div class="class-project-card-progress">
            <div class="class-project-progress-label">已完成 {{ completed }} / {{ project.tasks.length }} 項任務</div>
            <ProjectProgress :value="project.tasks.length ? Math.round(completed * 100 / project.tasks.length) : 0" />
          </div>
          <p v-if="project.members.length" class="class-meta"><AppIcon name="group" /> {{ project.members.map(member => member.name).join('、') }}</p>
          <p v-if="project.goal" class="school-project-text">{{ project.goal }}</p>
          <p v-if="project.description && project.description !== project.goal" class="school-project-text">{{ project.description }}</p>
        </section>

        <section class="card school-card" aria-labelledby="class-project-tasks">
          <h2 id="class-project-tasks">任務分工</h2>
          <p v-if="!project.tasks.length && !project.phases.length">這個專題還沒有任務。</p>
          <div v-for="group in taskGroups" :key="group.id" class="school-task-group">
            <h3 v-if="group.title">{{ group.title }}</h3>
            <p v-if="group.goal" class="school-project-text">{{ group.goal }}</p>
            <p v-if="!group.tasks.length">這個分區還沒有任務。</p>
            <details v-for="task in group.tasks" :key="task.id" class="school-project-task" @toggle="openDiscussion($event, task.id)">
              <summary>
                <strong>{{ task.title }}</strong>
                <span class="class-meta">{{ members.get(task.assigneeId ?? '') || '待分派' }}</span>
                <span class="badge" :class="TASK_STATUS_CONFIG[task.status]?.badgeClass">
                  {{ TASK_STATUS_CONFIG[task.status]?.label || '未設定' }}
                </span>
              </summary>
              <div class="school-project-task-body">
                <div class="class-project-alerts">
                  <span v-if="task.collaboratorId && members.has(task.collaboratorId)" class="class-meta">
                    <AppIcon name="group" /> 協作 {{ members.get(task.collaboratorId) }}
                  </span>
                  <span v-if="task.dueDate" class="class-meta">{{ task.dueDate }} 截止</span>
                  <span class="mono-metadata">完成度 {{ task.progress }}%</span>
                </div>
                <p v-if="task.description" class="school-project-text">{{ task.description }}</p>
                <p v-if="task.blocker?.reason" class="school-project-text">卡關原因：{{ task.blocker.reason }}</p>
                <p v-if="task.blocker?.needHelpWith" class="school-project-text">需要協助：{{ task.blocker.needHelpWith }}</p>
                <ul v-if="task.checklist?.length" class="school-task-checklist" aria-label="任務檢查清單">
                  <li v-for="item in task.checklist" :key="item.id">
                    <span role="img" :aria-label="item.done ? '已完成' : '未完成'">{{ item.done ? '✓' : '○' }}</span>
                    <span>{{ item.text }}</span>
                  </li>
                </ul>
                <SchoolTaskDiscussion v-if="project.canDiscussTasks && openedDiscussions.has(task.id)" :task-id="task.id" />
              </div>
            </details>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { api } from '../api';
import AppIcon from '../components/common/AppIcon.vue';
import ProjectProgress from '../components/common/ProjectProgress.vue';
import SchoolTaskDiscussion from '../components/schools/SchoolTaskDiscussion.vue';
import { TASK_STATUS_CONFIG, type ClassProjectObservation } from '../types';

const props = defineProps<{ classId: string; projectId: string }>();
const project = ref<ClassProjectObservation | null>(null);
const refresh = ref(0);
const loading = ref(false);
const error = ref('');
const openedDiscussions = ref(new Set<string>());

const members = computed(() => new Map(project.value?.members.map(member => [member.id, member.name])));
const completed = computed(() => project.value?.tasks.filter(task => task.status === 'done').length ?? 0);
const projectStatus = computed(() => {
  if (project.value?.status === 'archived') return '已封存';
  if (project.value?.status === 'completed') return '已結案';
  return '進行中';
});
const taskGroups = computed(() => {
  if (!project.value) return [];
  const groups = project.value.phases.map(phase => ({ ...phase, tasks: [] as ClassProjectObservation['tasks'] }));
  const byId = new Map(groups.map(group => [group.id, group]));
  const other = { id: '', title: groups.length ? '未分區' : '', goal: null, tasks: [] as ClassProjectObservation['tasks'] };
  for (const task of project.value.tasks) (byId.get(task.phaseId ?? '') ?? other).tasks.push(task);
  if (other.tasks.length) groups.push(other);
  return groups;
});

watch([() => props.classId, () => props.projectId, refresh], async ([classId, projectId], _, onCleanup) => {
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  openedDiscussions.value.clear();
  project.value = null;
  loading.value = true;
  error.value = '';
  try {
    const result = await api.observeClassProject(classId, projectId, controller.signal);
    if (!controller.signal.aborted) project.value = result;
  } catch (failure) {
    if (!controller.signal.aborted) error.value = failure instanceof Error ? failure.message : '無法載入班級專題。';
  } finally {
    if (!controller.signal.aborted) loading.value = false;
  }
}, { immediate: true });

function openDiscussion(event: Event, taskId: string) {
  if (project.value?.canDiscussTasks && (event.currentTarget as HTMLDetailsElement).open) {
    openedDiscussions.value.add(taskId);
  }
}
</script>
