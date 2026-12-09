<template>
  <div class="view-container school-project-view">
    <div class="school-heading">
      <RouterLink class="btn btn-secondary btn-sm" :to="{ name: 'Schools', query: { class: classId } }">
        <AppIcon name="arrow_back" /> 返回班級
      </RouterLink>
      <div class="class-project-alerts">
        <button v-if="project" class="btn btn-secondary btn-sm school-notes-jump" type="button" @click="jumpToNotes">
          <AppIcon name="chat_bubble_outline" /> 跳至留言
        </button>
        <button class="btn btn-secondary btn-sm" type="button" :disabled="loading || posting" @click="refresh++">
          更新
        </button>
      </div>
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
        <div class="school-project-main">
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
              <details v-for="task in group.tasks" :key="task.id" class="school-project-task">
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
                </div>
              </details>
            </div>
          </section>
        </div>

        <section class="card school-card school-project-notes" aria-labelledby="class-project-notes">
          <h2 ref="notesHeading" id="class-project-notes" tabindex="-1"><AppIcon name="chat_bubble_outline" /> 班級留言</h2>
          <form v-if="project.canComment" class="school-note-form" @submit.prevent="postNote">
            <label class="form-label" for="class-project-comment">寫留言</label>
            <textarea id="class-project-comment" v-model.trim="draft" class="form-input" maxlength="2000"
              rows="3" placeholder="寫下給這個小組的留言…" :disabled="posting" required></textarea>
            <button class="btn btn-primary btn-sm" type="submit" :disabled="!draft || posting">
              {{ posting ? '發佈中…' : '發佈留言' }}
            </button>
          </form>
          <p v-if="noteError" role="alert">{{ noteError }}</p>
          <p v-if="published" role="status">留言已發佈。</p>
          <p v-if="!project.notes.length">目前沒有留言。</p>
          <ul v-else class="school-note-list">
            <li v-for="note in project.notes" :key="note.id">
              <div class="school-note-byline">
                <strong>{{ note.author }}</strong>
                <time :datetime="note.createdAt">{{ formatDateTime(note.createdAt) }}</time>
              </div>
              <p class="school-project-text">{{ note.content }}</p>
            </li>
          </ul>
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
import { formatDateTime, TASK_STATUS_CONFIG, type ClassProjectObservation } from '../types';

const props = defineProps<{ classId: string; projectId: string }>();
const project = ref<ClassProjectObservation | null>(null);
const notesHeading = ref<HTMLElement | null>(null);
const refresh = ref(0);
const loading = ref(false);
const error = ref('');
const draft = ref('');
const posting = ref(false);
const noteError = ref('');
const published = ref(false);
let currentLoad: AbortController;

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

watch(() => [props.classId, props.projectId], () => {
  draft.value = '';
  posting.value = false;
  noteError.value = '';
  published.value = false;
});

watch([() => props.classId, () => props.projectId, refresh], async ([classId, projectId], _, onCleanup) => {
  const controller = new AbortController();
  currentLoad = controller;
  onCleanup(() => controller.abort());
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

function jumpToNotes() {
  notesHeading.value?.scrollIntoView({ block: 'start' });
  notesHeading.value?.focus({ preventScroll: true });
}

async function postNote() {
  if (!project.value?.canComment || !draft.value || posting.value) return;
  const { signal } = currentLoad;
  posting.value = true;
  noteError.value = '';
  published.value = false;
  try {
    const note = await api.addClassProjectNote(props.classId, props.projectId, draft.value, signal);
    if (signal.aborted || !project.value) return;
    project.value.notes.unshift(note);
    draft.value = '';
    published.value = true;
  } catch (failure) {
    if (!signal.aborted) noteError.value = failure instanceof Error ? failure.message : '無法發佈留言。';
  } finally {
    if (!signal.aborted) posting.value = false;
  }
}
</script>
