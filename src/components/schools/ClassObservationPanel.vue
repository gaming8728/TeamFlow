<template>
  <section class="school-observation" aria-label="班級學生與小組進度">
    <h4>班級學生</h4>
    <form class="school-inline-form school-enrollment-form" @submit.prevent="addStudent">
      <div class="form-group">
        <label for="class-student-email" class="form-label">學生的 TeamFlow 信箱</label>
        <input id="class-student-email" v-model.trim="studentEmail" class="form-input" type="email" required maxlength="254"
          placeholder="輸入同校學生的登入信箱" />
      </div>
      <button type="submit" class="btn btn-primary" :disabled="savingRoster || loading">加入班級</button>
    </form>
    <p v-if="enrollmentError" role="alert">{{ enrollmentError }}</p>
    <p v-if="enrollmentMessage" role="status">{{ enrollmentMessage }}</p>
    <details v-if="observation || loading" class="student-form-options" open>
      <summary>學生名單{{ observation ? `（${observation.students.length} 人）` : '' }}</summary>
      <div class="student-form-fields">
        <p v-if="!observation">載入學生名單中…</p>
        <p v-else-if="!observation.students.length">班級還沒有學生。</p>
        <ul v-else class="school-member-list">
          <li v-for="student in observation.students" :key="student.id">
            <div>
              <strong>{{ student.name }}</strong>
              <small>{{ student.email }}</small>
              <small v-if="studentGroups.has(student.id)">小組專題：{{ studentGroups.get(student.id)?.join('、') }}</small>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" :aria-label="`將 ${student.name} 移出班級`"
              :disabled="savingRoster" @click="removeStudent(student)">
              {{ removingStudentId === student.id ? '移出中…' : '移出班級' }}
            </button>
            <p v-if="removalError?.studentId === student.id" class="school-member-error" role="alert">{{ removalError.message }}</p>
          </li>
        </ul>
      </div>
    </details>
    <div class="school-heading">
      <h4>班級小組進度</h4>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="loading || savingRoster" @click="refresh++">
        <AppIcon name="refresh" /> 更新進度
      </button>
    </div>
    <p v-if="loading" role="status">載入小組進度中…</p>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <p v-else-if="observation && !observation.groups.length">這個班級還沒有小組專題。</p>
    <details v-for="group in observation?.groups" :key="group.id" class="student-form-options school-group">
      <summary>
        {{ group.title }}
        <span class="mono-metadata">{{ group.completedCount }} / {{ group.tasks.length }} 項完成（{{ completion(group) }}%）</span>
        <span v-if="group.overdueCount" class="badge badge-rose">{{ group.overdueCount }} 項逾期</span>
        <span v-if="group.blockedCount" class="badge badge-amber">{{ group.blockedCount }} 項需協助</span>
      </summary>
      <div class="student-form-fields">
        <p>組員：{{ group.members.map(member => member.name).join('、') || '尚無組員' }}</p>
        <p v-if="group.dueDate">專題截止日：{{ group.dueDate }}</p>
        <p>專題狀態：{{ projectStatus(group.status) }}</p>
        <p v-if="!group.tasks.length">這個小組還沒有任務。</p>
        <div v-else class="school-task-table">
          <table :aria-label="group.title + ' 的任務分工'">
            <thead>
              <tr><th scope="col">任務</th><th scope="col">分工</th><th scope="col">截止日</th><th scope="col">狀態</th></tr>
            </thead>
            <tbody>
              <tr v-for="task in group.tasks" :key="task.id">
                <th scope="row">{{ task.title }}</th>
                <td>
                  {{ memberName(group, task.assigneeId) || '待分派' }}
                  <small v-if="memberName(group, task.collaboratorId)">協作：{{ memberName(group, task.collaboratorId) }}</small>
                </td>
                <td>{{ task.dueDate || '未設定' }}</td>
                <td>
                  <span class="badge" :class="TASK_STATUS_CONFIG[task.status]?.badgeClass">
                    {{ TASK_STATUS_CONFIG[task.status]?.label || '未設定' }}
                  </span>
                  <span v-if="task.overdue" class="badge badge-rose">逾期</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </details>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { api } from '../../api';
import { TASK_STATUS_CONFIG, type ClassObservation } from '../../types';
import AppIcon from '../common/AppIcon.vue';

type ObservedGroup = ClassObservation['groups'][number];
type ClassStudent = ClassObservation['students'][number];

const props = defineProps<{ classId: string }>();
const observation = ref<ClassObservation | null>(null);
const loading = ref(true);
const error = ref('');
const refresh = ref(0);
const studentEmail = ref('');
const addingStudent = ref(false);
const removingStudentId = ref<string | null>(null);
const removalError = ref<{ studentId: string; message: string } | null>(null);
const enrollmentError = ref('');
const enrollmentMessage = ref('');
const savingRoster = computed(() => addingStudent.value || removingStudentId.value !== null);
const studentGroups = computed(() => {
  const groups = new Map<string, string[]>();
  for (const group of observation.value?.groups ?? []) {
    for (const member of group.members) {
      const titles = groups.get(member.id) ?? [];
      titles.push(group.title);
      groups.set(member.id, titles);
    }
  }
  return groups;
});

async function addStudent() {
  if (savingRoster.value || !studentEmail.value) return;
  addingStudent.value = true;
  enrollmentError.value = '';
  enrollmentMessage.value = '';
  removalError.value = null;
  try {
    const student = await api.addClassStudent(props.classId, studentEmail.value);
    studentEmail.value = '';
    enrollmentMessage.value = `已加入${student.name}。`;
    refresh.value++;
  } catch (failure) {
    enrollmentError.value = failure instanceof Error ? failure.message : '無法加入學生。';
  } finally {
    addingStudent.value = false;
  }
}

async function removeStudent(student: ClassStudent) {
  if (savingRoster.value) return;
  removingStudentId.value = student.id;
  removalError.value = null;
  enrollmentError.value = '';
  enrollmentMessage.value = '';
  try {
    await api.removeClassStudent(props.classId, student.id);
    enrollmentMessage.value = `已將 ${student.name} 移出班級。`;
    refresh.value++;
  } catch (failure) {
    removalError.value = { studentId: student.id, message: failure instanceof Error ? failure.message : '無法移出學生。' };
  } finally {
    removingStudentId.value = null;
  }
}

watch([() => props.classId, refresh], async ([classId], _, onCleanup) => {
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  observation.value = null;
  error.value = '';
  loading.value = true;
  try {
    const result = await api.observeClass(classId, controller.signal);
    if (!controller.signal.aborted) observation.value = result;
  } catch (failure) {
    if (!controller.signal.aborted) error.value = failure instanceof Error ? failure.message : '無法載入班級進度。';
  } finally {
    if (!controller.signal.aborted) loading.value = false;
  }
}, { immediate: true });

function completion(group: ObservedGroup) {
  return Math.round(group.completedCount * 100 / Math.max(group.tasks.length, 1));
}

function memberName(group: ObservedGroup, id: string | null) {
  return group.members.find(member => member.id === id)?.name;
}

function projectStatus(status: string | null) {
  if (status === 'archived') return '已封存';
  if (status === 'completed') return '已結案';
  return '進行中';
}
</script>
