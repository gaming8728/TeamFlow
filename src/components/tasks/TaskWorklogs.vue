<template>
  <section class="task-worklogs" aria-labelledby="task-worklogs-heading">
    <header class="task-worklogs-header">
      <h3 id="task-worklogs-heading"><AppIcon name="schedule" /> 記錄實際工時</h3>
      <span>已累計 <strong>{{ task.actualHours || 0 }} hr</strong></span>
    </header>

    <form v-if="!projectStore.observation" class="task-worklog-form" @submit.prevent="addWorklog">
      <input v-model.number="newHours" class="form-input" type="number" min="0.01" step="0.01"
        placeholder="工時 (hr)" aria-label="新增工時（小時）" required />
      <input v-model="newNote" class="form-input" type="text"
        placeholder="這次投入內容（選填）" aria-label="這次投入內容" />
      <div class="task-worklog-actions">
        <button type="submit" class="btn btn-secondary btn-sm" :disabled="saving">＋ 增加工時</button>
        <button type="submit" class="btn btn-subtle btn-sm" value="deduct" :disabled="saving">－ 扣減工時</button>
      </div>
    </form>

    <p v-if="error" class="task-worklog-error" role="alert">{{ error }}</p>
    <p v-if="!worklogs.length" class="task-worklog-empty">尚無工時紀錄。</p>
    <ul v-else class="task-worklog-list" aria-label="實際工時紀錄">
      <li v-for="record in worklogs" :key="record.id" class="task-worklog-record">
        <div class="task-worklog-header">
          <div class="task-worklog-entry">
            <strong>{{ record.hours > 0 ? '+' : '' }}{{ record.hours }} hr</strong>
            <span>{{ record.memberName }}</span>
            <time v-if="record.date" :datetime="record.date">{{ formatDateTime(record.date) }}</time>
          </div>
          <button v-if="canEdit(record) && editing?.id !== record.id" type="button" class="btn btn-subtle btn-sm"
            :disabled="saving" @click="startEdit(record)">編輯紀錄</button>
        </div>

        <form v-if="editing?.id === record.id && canEdit(record)" class="task-worklog-form" @submit.prevent="updateWorklog">
          <input v-model.number="editedHours" class="form-input" type="number" step="0.01"
            aria-label="修改工時（小時，負值代表扣減）" required />
          <input v-model="editedNote" class="form-input" type="text"
            placeholder="投入內容（選填）" aria-label="修改投入內容" />
          <div class="task-worklog-actions">
            <button type="button" class="btn btn-secondary btn-sm" :disabled="saving" @click="cancelEdit">取消</button>
            <button type="submit" class="btn btn-primary btn-sm" :disabled="saving">儲存</button>
          </div>
        </form>
        <p v-else-if="record.note" class="task-worklog-note">{{ record.note }}</p>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useAuthStore } from '../../stores/auth';
import { useProjectStore } from '../../stores/project';
import { formatDateTime, type Task, type TaskWorklog } from '../../types';
import AppIcon from '../common/AppIcon.vue';

const props = defineProps<{ task: Task }>();
const authStore = useAuthStore();
const projectStore = useProjectStore();
const newHours = ref<number | ''>('');
const newNote = ref('');
const editedHours = ref<number | ''>('');
const editedNote = ref('');
const editing = ref<TaskWorklog | null>(null);
const saving = ref(false);
const error = ref('');
const worklogs = computed(() => [...(props.task.worklogs ?? [])].reverse());

function canEdit(record: TaskWorklog) {
  return !projectStore.observation && (projectStore.isLeader || record.memberId === authStore.currentUser?.id);
}

function startEdit(record: TaskWorklog) {
  editing.value = { ...record };
  editedHours.value = record.hours;
  editedNote.value = record.note;
  error.value = '';
}

function cancelEdit() {
  editing.value = null;
  error.value = '';
}

async function save(hours: number, note: string, record?: TaskWorklog) {
  if (saving.value) return false;
  saving.value = true;
  error.value = '';
  try {
    return await projectStore.saveTaskWorklog(props.task.id, { hours, note }, record);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '儲存工時失敗，請再試一次。';
    return false;
  } finally {
    saving.value = false;
  }
}

async function addWorklog(event: SubmitEvent) {
  if (typeof newHours.value !== 'number') return;
  const direction = event.submitter instanceof HTMLButtonElement && event.submitter.value === 'deduct' ? -1 : 1;
  if (await save(direction * newHours.value, newNote.value)) {
    newHours.value = '';
    newNote.value = '';
  }
}

async function updateWorklog() {
  if (!editing.value || typeof editedHours.value !== 'number') return;
  if (await save(editedHours.value, editedNote.value, editing.value)) cancelEdit();
}
</script>
