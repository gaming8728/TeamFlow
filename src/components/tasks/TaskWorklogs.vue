<template>
  <section class="task-worklogs" aria-labelledby="task-worklogs-heading">
    <header class="task-worklog-header">
      <h3 id="task-worklogs-heading"><AppIcon name="schedule" /> 記錄實際工時</h3>
      <span>已累計 <strong>{{ formatWorkDuration(task.actualHours || 0) }}</strong></span>
    </header>

    <form v-if="!projectStore.observation" class="task-worklog-form" @submit.prevent="addWorklog">
      <label class="task-worklog-field">小時
        <input v-model.number="newHours" class="form-input" type="number" min="0" step="1" placeholder="0" />
      </label>
      <label class="task-worklog-field">分鐘
        <input v-model.number="newMinutes" class="form-input" type="number" min="0" max="59" step="1" placeholder="0" />
      </label>
      <label class="task-worklog-field task-worklog-note-field">投入內容（選填）
        <input v-model="newNote" class="form-input" type="text" placeholder="這次做了什麼？" />
      </label>
      <div class="task-worklog-actions">
        <button type="submit" class="btn btn-secondary btn-sm" :disabled="saving">＋ 增加工時</button>
        <button type="submit" class="btn btn-subtle btn-sm" value="deduct" :disabled="saving">－ 扣減工時</button>
      </div>
    </form>

    <p v-if="error" class="task-worklog-error" role="alert">{{ error }}</p>
    <p v-if="hasExcessDeductions" class="task-worklog-empty">扣減超過已記錄工時，累計以 0 計。</p>
    <p v-if="!worklogs.length" class="task-worklog-empty">尚無工時紀錄。</p>
    <ul v-else class="task-worklog-list" aria-label="實際工時紀錄">
      <li v-for="record in visibleWorklogs" :key="record.id" class="task-worklog-record">
        <div class="task-worklog-header">
          <div class="task-worklog-entry">
            <strong>{{ record.hours > 0 ? '+' : '' }}{{ formatWorkDuration(record.hours) }}</strong>
            <span>{{ record.memberName }}</span>
            <time v-if="record.date" :datetime="record.date">{{ formatDateTime(record.date) }}</time>
          </div>
          <div v-if="canEdit(record) && editing?.id !== record.id" class="task-worklog-actions">
            <button type="button" class="btn btn-subtle btn-sm" :disabled="saving" @click="startEdit(record)">編輯</button>
            <button type="button" class="btn btn-danger btn-sm" :disabled="saving" @click="deleteWorklog(record)">刪除</button>
          </div>
        </div>

        <form v-if="editing?.id === record.id && canEdit(record)" class="task-worklog-form" @submit.prevent="updateWorklog">
          <label class="task-worklog-field">小時
            <input v-model.number="editedHours" class="form-input" type="number" min="0" step="1" placeholder="0" />
          </label>
          <label class="task-worklog-field">分鐘
            <input v-model.number="editedMinutes" class="form-input" type="number" min="0" :max="minuteStep === 1 ? 59 : 59.99"
              :step="minuteStep" placeholder="0" />
          </label>
          <label class="task-worklog-field task-worklog-note-field">投入內容（選填）
            <input v-model="editedNote" class="form-input" type="text" />
          </label>
          <div class="task-worklog-actions">
            <select v-model.number="editedDirection" class="form-select task-worklog-direction" aria-label="工時調整類型">
              <option :value="1">增加</option>
              <option :value="-1">扣減</option>
            </select>
            <button type="button" class="btn btn-secondary btn-sm" :disabled="saving" @click="cancelEdit">取消</button>
            <button type="submit" class="btn btn-primary btn-sm" :disabled="saving">儲存</button>
          </div>
        </form>
        <p v-else-if="record.note" class="task-worklog-note">{{ record.note }}</p>
      </li>
    </ul>
    <nav v-if="pageCount > 1" class="task-worklog-pagination" aria-label="工時紀錄分頁">
      <span role="status">第 {{ page }} / {{ pageCount }} 頁 · 共 {{ worklogs.length }} 筆</span>
      <div class="task-worklog-actions">
        <button type="button" class="btn btn-secondary btn-sm" :disabled="saving || page === 1" @click="page--">較新</button>
        <button type="button" class="btn btn-secondary btn-sm" :disabled="saving || page === pageCount" @click="page++">較舊</button>
      </div>
    </nav>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useAuthStore } from '../../stores/auth';
import { useProjectStore } from '../../stores/project';
import { formatDateTime, formatWorkDuration, type Task, type TaskWorklog, type TaskWorklogInput } from '../../types';
import AppIcon from '../common/AppIcon.vue';

const props = defineProps<{ task: Task }>();
const authStore = useAuthStore();
const projectStore = useProjectStore();
const newHours = ref<number | ''>('');
const newMinutes = ref<number | ''>('');
const newNote = ref('');
const editedHours = ref<number | ''>('');
const editedMinutes = ref<number | ''>('');
const editedDirection = ref(1);
const minuteStep = ref(1);
const editedNote = ref('');
const editing = ref<TaskWorklog | null>(null);
const saving = ref(false);
const error = ref('');
const worklogs = computed(() => props.task.worklogs ?? []);
const pageSize = 3;
const page = ref(1);
const pageCount = computed(() => Math.max(1, Math.ceil(worklogs.value.length / pageSize)));
const visibleWorklogs = computed(() => {
  const end = worklogs.value.length - (page.value - 1) * pageSize;
  return worklogs.value.slice(Math.max(0, end - pageSize), end).reverse();
});
watch(pageCount, count => { page.value = Math.min(page.value, count); });
const hasExcessDeductions = computed(() => worklogs.value.reduce((sum, record) => sum + Math.round(record.hours * 6000), 0) < 0);

function canEdit(record: TaskWorklog) {
  return !projectStore.observation && (projectStore.isLeader || record.memberId === authStore.currentUser?.id);
}

function startEdit(record: TaskWorklog) {
  editing.value = { ...record };
  const duration = Math.round(Math.abs(record.hours) * 6000);
  editedHours.value = Math.floor(duration / 6000);
  editedMinutes.value = (duration % 6000) / 100;
  minuteStep.value = duration % 100 === 0 ? 1 : 0.01;
  editedDirection.value = record.hours < 0 ? -1 : 1;
  editedNote.value = record.note;
  error.value = '';
}

function cancelEdit() {
  editing.value = null;
  error.value = '';
}

async function save(data: TaskWorklogInput | null, record?: TaskWorklog) {
  if (saving.value) return false;
  saving.value = true;
  error.value = '';
  try {
    return await projectStore.updateTaskWorklogs(props.task.id, data, record);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '更新工時失敗，請再試一次。';
    return false;
  } finally {
    saving.value = false;
  }
}

async function addWorklog(event: SubmitEvent) {
  const minutes = Number(newHours.value) * 60 + Number(newMinutes.value);
  if (!minutes) {
    error.value = '請輸入至少 1 分鐘。';
    return;
  }
  const direction = event.submitter instanceof HTMLButtonElement && event.submitter.value === 'deduct' ? -1 : 1;
  if (await save({ minutes: direction * minutes, note: newNote.value })) {
    page.value = 1;
    newHours.value = '';
    newMinutes.value = '';
    newNote.value = '';
  }
}

async function updateWorklog() {
  if (!editing.value) return;
  const minutes = Math.round((Number(editedHours.value) * 60 + Number(editedMinutes.value)) * 100) / 100;
  if (await save({ minutes: editedDirection.value * minutes, note: editedNote.value }, editing.value)) cancelEdit();
}

async function deleteWorklog(record: TaskWorklog) {
  if (!confirm('確定要刪除這筆工時紀錄嗎？')) return;
  await save(null, record);
}
</script>
