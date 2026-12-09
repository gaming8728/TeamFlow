<template>
  <section class="school-observation" aria-label="班級小組觀察">
    <div class="school-heading">
      <h4>班級小組進度</h4>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="loading" @click="refresh++">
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
import { ref, watch } from 'vue';
import { api } from '../../api';
import { TASK_STATUS_CONFIG, type ClassObservation } from '../../types';
import AppIcon from '../common/AppIcon.vue';

type ObservedGroup = ClassObservation['groups'][number];

const props = defineProps<{ classId: string }>();
const observation = ref<ClassObservation | null>(null);
const loading = ref(true);
const error = ref('');
const refresh = ref(0);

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
