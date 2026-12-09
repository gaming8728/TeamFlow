<template>
  <section class="school-observation" aria-label="班級學生與小組進度">
    <div class="school-heading">
      <h3>學生小組專題</h3>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="loading || savingRoster" @click="refresh++">
        更新進度
      </button>
    </div>
    <p v-if="loading" class="class-empty" role="status">載入小組進度中…</p>
    <p v-else-if="error" class="class-empty" role="alert">{{ error }}</p>
    <div v-else-if="observation && !observation.groups.length" class="class-empty">
      <span class="class-icon"><AppIcon name="folder_open" /></span>
      <strong>這個班級還沒有小組專題</strong>
    </div>
    <div v-else class="school-project-list">
      <ClassProjectCard v-for="group in observation?.groups" :key="group.id" :title="group.title" :status="group.status"
        :due-date="group.dueDate" :members="group.members" :total="group.tasks.length" :completed="group.completedCount"
        :overdue="group.overdueCount" :blocked="group.blockedCount">
        <RouterLink class="btn btn-primary btn-sm" :to="{ name: 'SchoolProject', params: { classId, projectId: group.id } }"
          :aria-label="`檢視專題：${group.title}`">
          檢視專題 <AppIcon name="chevron_right" />
        </RouterLink>
      </ClassProjectCard>
    </div>
    <details class="class-roster">
      <summary><AppIcon name="groups" /> <strong>學生名單</strong>
        <span v-if="observation" class="mono-metadata">{{ observation.students.length }} 人</span>
      </summary>
      <div class="class-roster-body">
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
        <p v-if="loading" role="status">載入學生名單中…</p>
        <p v-else-if="!observation">無法載入學生名單。</p>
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
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { api } from '../../api';
import type { ClassObservation } from '../../types';
import AppIcon from '../common/AppIcon.vue';
import ClassProjectCard from './ClassProjectCard.vue';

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

</script>
