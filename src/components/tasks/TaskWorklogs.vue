<template>
  <section class="task-worklogs" aria-labelledby="task-worklogs-heading">
    <div v-if="!projectStore.observation" class="task-worklog-new">
      <h3 id="task-worklogs-heading">這次花了多久？</h3>
      <form class="task-worklog-form task-worklog-add" @submit.prevent="addWorklog">
        <label class="task-worklog-field">小時
          <input v-model.number="newHours" class="form-input" type="number" min="0" step="1" inputmode="numeric"
            placeholder="0" :disabled="saving" />
        </label>
        <label class="task-worklog-field">分鐘
          <input v-model.number="newMinutes" class="form-input" type="number" min="0" max="59" step="1"
            inputmode="numeric" placeholder="0" :disabled="saving" />
        </label>
        <label class="task-worklog-field task-worklog-note-field">做了什麼？（選填）
          <input v-model="newNote" class="form-input" type="text" placeholder="例如：整理文獻摘要" :disabled="saving" />
        </label>
        <button type="submit" class="btn btn-primary" :disabled="saving">
          <AppIcon name="add" /> {{ saving ? '儲存中…' : '新增紀錄' }}
        </button>
      </form>
    </div>
    <p v-if="error" class="task-worklog-error" role="alert">{{ error }}</p>
    <div class="task-worklog-header task-worklog-history">
      <h3 :id="projectStore.observation ? 'task-worklogs-heading' : undefined">紀錄</h3>
      <span role="status">已累計時間 <strong>{{ formatWorkDuration(task.actualHours || 0) }}</strong></span>
    </div>

    <p v-if="hasExcessDeductions" class="task-worklog-empty">扣減超過已記錄工時，累計以 0 計。</p>
    <p v-if="!worklogs.length" class="task-worklog-empty">尚無工時紀錄。</p>
    <ul v-else id="task-worklog-list" class="task-worklog-list" :class="{ 'is-expanded': showAll }"
      aria-label="實際工時紀錄" :tabindex="showAll ? 0 : undefined">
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
            <button type="button" class="btn btn-secondary btn-sm" :disabled="saving" @click="cancelEdit">取消</button>
            <button type="submit" class="btn btn-primary btn-sm" :disabled="saving">儲存</button>
          </div>
        </form>
        <p v-else-if="record.note" class="task-worklog-note">{{ record.note }}</p>
      </li>
    </ul>
    <button v-if="worklogs.length > recentCount" type="button" class="btn btn-subtle btn-sm task-worklog-more"
      aria-controls="task-worklog-list" :aria-expanded="showAll" @click="showAll = !showAll">
      {{ showAll ? '收合舊紀錄' : `顯示全部 ${worklogs.length} 筆紀錄` }}
    </button>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import AppIcon from '../common/AppIcon.vue';
import { useAuthStore } from '../../stores/auth';
import { useProjectStore } from '../../stores/project';
import { formatDateTime, formatWorkDuration, type Task, type TaskWorklog, type TaskWorklogInput } from '../../types';

const props = defineProps<{ task: Task }>();
const authStore = useAuthStore();
const projectStore = useProjectStore();
const newHours = ref<number | ''>('');
const newMinutes = ref<number | ''>('');
const newNote = ref('');
const editedHours = ref<number | ''>('');
const editedMinutes = ref<number | ''>('');
const minuteStep = ref(1);
const editedNote = ref('');
const editing = ref<TaskWorklog | null>(null);
const saving = ref(false);
const error = ref('');
const worklogs = computed(() => props.task.worklogs ?? []);
const recentCount = 3;
const showAll = ref(false);
const visibleWorklogs = computed(() => worklogs.value.slice(showAll.value ? 0 : -recentCount).reverse());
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

async function addWorklog() {
  const hours = Number(newHours.value);
  const minutes = Number(newMinutes.value);
  const totalMinutes = hours * 60 + minutes;
  if (!Number.isInteger(hours) || hours < 0 || !Number.isInteger(minutes) || minutes < 0 || minutes > 59) {
    error.value = '請輸入整數小時，分鐘限 0 到 59。';
    return;
  }
  if (totalMinutes === 0) {
    error.value = '請輸入至少 1 分鐘。';
    return;
  }
  if (!await save({ minutes: totalMinutes, note: newNote.value.trim() })) return;
  newHours.value = '';
  newMinutes.value = '';
  newNote.value = '';
  if (showAll.value) {
    await nextTick();
    document.getElementById('task-worklog-list')?.scrollTo({ top: 0 });
  }
}

async function updateWorklog() {
  if (!editing.value) return;
  const minutes = Math.round((Number(editedHours.value) * 60 + Number(editedMinutes.value)) * 100) / 100;
  const direction = editing.value.hours < 0 ? -1 : 1;
  if (await save({ minutes: direction * minutes, note: editedNote.value }, editing.value)) cancelEdit();
}

async function deleteWorklog(record: TaskWorklog) {
  if (!confirm('確定要刪除這筆工時紀錄嗎？')) return;
  await save(null, record);
}
</script>
