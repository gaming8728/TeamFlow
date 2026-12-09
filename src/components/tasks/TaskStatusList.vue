<template>
  <div class="status-task-layout" :class="{ 'status-task-layout--split': selected }">
    <div class="status-task-main">
      <slot name="controls" />
      <slot name="before-groups" />
      <div v-if="groups.length" class="status-task-groups">
        <section v-for="group in groups" :key="group.key" class="status-task-group">
          <slot name="group-header" :group="group">
            <header class="status-task-group-heading">
              <span class="badge-dot" aria-hidden="true" :style="{ color: group.dotColor }"></span>
              <h2>{{ group.label }}</h2>
              <span class="mono-metadata">{{ group.tasks.length }}</span>
              <span v-if="group.key === 'inprogress'" class="status-task-progress mono-metadata">{{ progress }}% 完成</span>
            </header>
          </slot>
          <div v-if="!group.collapsed && group.tasks.length" class="status-task-rows">
            <button v-for="task in group.tasks" :key="task.id" type="button" class="status-task-row"
              :class="{ 'is-selected': task.id === selected?.id }" :aria-pressed="task.id === selected?.id"
              @click="selectTask(task)">
              <AppIcon :name="task.priority === 'urgent' || task.priority === 'high' ? 'warning' : 'bar_chart'"
                class="status-task-priority-icon" :class="TASK_PRIORITY_CONFIG[task.priority]?.badgeClass" />
              <span class="mono-metadata status-task-code" :title="task.id">{{ taskLabel(task.id) }}</span>
              <span class="status-task-name">{{ task.title }}</span>
              <span :class="['badge', TASK_PRIORITY_CONFIG[task.priority]?.badgeClass]" class="status-task-priority">
                {{ priorityLabel(task) }}
              </span>
              <span class="mono-metadata status-task-hours">{{ task.estimatedHours }} hr</span>
              <span class="status-task-assignee">
                <UserAvatar v-if="member(task)" :name="member(task)?.name" :avatar-url="member(task)?.avatar"
                  :avatar-color="member(task)?.avatarColor" size="xs" />
                <span>{{ member(task)?.name || '未指派' }}</span>
              </span>
              <span v-if="task.dueDate" class="mono-metadata status-task-date">{{ shortDate(task.dueDate) }}</span>
            </button>
          </div>
          <slot v-else-if="!group.collapsed" name="empty-group" :group="group" />
        </section>
      </div>
      <slot v-else name="empty" />
    </div>

    <aside v-if="selected" class="status-task-inspector" aria-label="任務檢視" aria-live="polite">
      <div class="status-inspector-heading">
        <span class="badge badge-sage mono-metadata" :title="selected.id">{{ taskLabel(selected.id) }}</span>
        <span>{{ TASK_STATUS_CONFIG[selected.status]?.label }}</span>
      </div>
      <div>
        <h2>{{ selected.title }}</h2>
        <p v-if="selected.description">{{ selected.description }}</p>
      </div>
      <dl class="card status-inspector-meta">
        <div><dt>主責人</dt><dd>{{ member(selected)?.name || '未指派' }}</dd></div>
        <div><dt>優先度</dt><dd><span :class="['badge', TASK_PRIORITY_CONFIG[selected.priority]?.badgeClass]">{{ priorityLabel(selected) }}</span></dd></div>
        <div><dt>預估工時</dt><dd class="mono-metadata">{{ selected.estimatedHours }} hr</dd></div>
        <div><dt>預計截止</dt><dd class="mono-metadata">{{ selected.dueDate ? shortDate(selected.dueDate) : '無期限' }}</dd></div>
      </dl>
      <div v-if="selected.checklist?.length" class="status-inspector-checklist">
        <h3>子任務檢查清單 ({{ selected.checklist.filter(item => item.done).length }}/{{ selected.checklist.length }})</h3>
        <label v-for="item in selected.checklist" :key="item.id" class="status-inspector-check">
          <input type="checkbox" :checked="item.done" :disabled="!canUpdateChecklist || isSavingChecklist"
            @change="updateChecklist(item.id, $event)" />
          <span :class="{ 'is-done': item.done }">{{ item.text }}</span>
        </label>
      </div>
      <div class="status-inspector-actions">
        <button type="button" class="btn btn-secondary btn-sm" @click="openDetails(selected)">檢視完整任務</button>
        <slot name="task-actions" :task="selected" />
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useAuthStore } from '../../stores/auth';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import { TASK_PRIORITY_CONFIG, TASK_STATUS_CONFIG, type Phase, type Project, type Task, type TaskStatusKey } from '../../types';
import { taskLabel } from '../../utils/task-label';
import AppIcon from '../common/AppIcon.vue';
import UserAvatar from '../common/UserAvatar.vue';

interface TaskGroup {
  key: string;
  label: string;
  tasks: Task[];
  dotColor?: string;
  phase?: Phase;
  collapsed?: boolean;
  totalTasks?: number;
}

const props = defineProps<{ tasks: Task[]; project: Project; phaseGroups?: TaskGroup[] }>();
const projectStore = useProjectStore();
const authStore = useAuthStore();
const uiStore = useUiStore();
const selectedId = ref('');
const isSavingChecklist = ref(false);
const order: TaskStatusKey[] = ['inprogress', 'review', 'todo', 'backlog', 'blocked', 'done'];
const groups = computed<TaskGroup[]>(() => props.phaseGroups ?? order.map(key => ({
  ...TASK_STATUS_CONFIG[key], key, tasks: props.tasks.filter(task => task.status === key)
})).filter(group => group.tasks.length));
const visibleTasks = computed(() => groups.value.flatMap(group => group.collapsed ? [] : group.tasks));
const selected = computed(() => visibleTasks.value.find(task => task.id === selectedId.value) ?? visibleTasks.value[0]);
const progress = computed(() => Math.round(props.project.tasks.filter(task => task.status === 'done').length / Math.max(props.project.tasks.length, 1) * 100));
const canUpdateChecklist = computed(() => !projectStore.observation && (projectStore.isLeader
  || selected.value?.assigneeId === authStore.currentUser?.id || selected.value?.collaboratorId === authStore.currentUser?.id));

function member(task: Task) {
  return props.project.members.find(person => person.id === task.assigneeId);
}

function priorityLabel(task: Task) {
  return task.priority === 'urgent' ? '緊急優先' : `${TASK_PRIORITY_CONFIG[task.priority]?.label ?? '中'}優先度`;
}

function shortDate(value: string) {
  const parts = value.match(/^\d{4}-(\d{2})-(\d{2})/);
  return parts ? `${parts[1]}/${parts[2]}` : value;
}

function openDetails(task: Task) {
  uiStore.openModal('modal-task-detail', task);
}

function selectTask(task: Task) {
  selectedId.value = task.id;
  if (!window.matchMedia('(min-width: 1200px)').matches) openDetails(task);
}

async function updateChecklist(id: string, event: Event) {
  const task = selected.value;
  if (!task || !canUpdateChecklist.value) return;
  const input = event.target as HTMLInputElement;
  const checklist = task.checklist.map(item => item.id === id ? { ...item, done: input.checked } : item);
  const progress = Math.round(checklist.filter(item => item.done).length / checklist.length * 100);
  isSavingChecklist.value = true;
  try {
    await projectStore.saveTask({ id: task.id, checklist, progress });
  } catch {
    input.checked = !input.checked;
  } finally {
    isSavingChecklist.value = false;
  }
}
</script>
