<template>
  <ModalWrapper name="modal-project-create" maxWidth="520px" :dismissible="!isSubmitting">
    <template #title>
      <span><AppIcon name="add" /> 建立專題</span>
    </template>

    <form @submit.prevent="handleSubmit" class="project-create-form">
      <div class="form-group">
        <label for="new-project-title" class="form-label">專題名稱 *</label>
        <input
          id="new-project-title"
          data-initial-focus
          type="text"
          v-model="title"
          class="form-input"
          required
          placeholder="例如：自然課生態報告、校園探究、期末專案"
        />
      </div>

      <div v-if="classOptions.length" class="form-group">
        <label for="new-project-class" class="form-label">所屬班級</label>
        <select id="new-project-class" v-model="classId" class="form-select" aria-describedby="new-project-class-help">
          <option value="">獨立專題</option>
          <optgroup v-for="school in classOptions" :key="school.id" :label="school.name">
            <option v-for="classroom in school.classes" :key="classroom.id" :value="classroom.id">{{ classroom.name }}</option>
          </optgroup>
        </select>
        <p id="new-project-class-help" class="task-planning-note">班級專題可邀請同班同學，負責老師可查看分工和進度。</p>
      </div>
      <p v-if="classError" class="task-planning-note" role="alert">{{ classError }}</p>

      <div class="form-group">
        <label for="new-project-goal" class="form-label">要交什麼成果？（選填）</label>
        <textarea
          id="new-project-goal"
          v-model="goal"
          class="form-textarea"
          rows="2"
          placeholder="例如：8 頁簡報和 5 分鐘口頭報告"
        ></textarea>
      </div>

      <div class="form-group">
        <label for="new-project-due-date" class="form-label">交件日期（選填）</label>
        <input id="new-project-due-date" type="date" v-model="dueDate" class="form-input" />
      </div>

      <details class="student-form-options">
        <summary>其他設定（簡介、開始日期、成果審核）</summary>
        <div class="student-form-fields">
          <div class="form-group">
            <label for="new-project-description" class="form-label">專題簡介</label>
            <textarea id="new-project-description" v-model="description" class="form-textarea" rows="2"
              placeholder="例如：記下老師的作業要求或你們選題的原因"></textarea>
          </div>
          <div class="form-group">
            <label for="new-project-start-date" class="form-label">開始日期</label>
            <input id="new-project-start-date" type="date" v-model="startDate" class="form-input" />
          </div>
          <label class="checkbox-label">
            <input type="checkbox" v-model="requireReview" />
            <span>需要其他組員審核成果後，任務才能完成</span>
          </label>
        </div>
      </details>

      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" :disabled="isSubmitting" @click="uiStore.closeModal()">
          取消
        </button>
        <button type="submit" class="btn btn-primary" :disabled="isSubmitting || classLoading || invalidClass">
          {{ isSubmitting ? '建立中…' : '建立專題' }}
        </button>
      </div>
    </form>
  </ModalWrapper>
</template>

<script setup lang="ts">
import AppIcon from '../common/AppIcon.vue';
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import ModalWrapper from './ModalWrapper.vue';
import { api } from '../../api';
import type { SchoolMembership } from '../../types';

const router = useRouter();
const projectStore = useProjectStore();
const uiStore = useUiStore();

const title = ref('');
const goal = ref('');
const description = ref('');
const startDate = ref('');
const dueDate = ref('');
const requireReview = ref(true);
const isSubmitting = ref(false);
const classId = ref('');
const classOptions = ref<SchoolMembership[]>([]);
const classLoading = ref(false);
const classError = ref('');
const invalidClass = computed(() => !!classId.value &&
  !classOptions.value.some(school => school.classes.some(classroom => classroom.id === classId.value)));

watch(() => uiStore.activeModal, async (modal, _, onCleanup) => {
  if (modal !== 'modal-project-create') return;
  title.value = '';
  goal.value = '';
  description.value = '';
  const today = new Date();
  startDate.value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  dueDate.value = '';
  requireReview.value = true;
  classId.value = uiStore.modalPayload?.classId || '';
  classOptions.value = [];
  classError.value = '';
  classLoading.value = true;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  try {
    const { schools } = await api.listSchools(controller.signal);
    if (controller.signal.aborted) return;
    classOptions.value = schools.filter(school => school.role === 'student' && school.classes.length);
    if (invalidClass.value) classError.value = '目前無法使用原先選擇的班級，請回「學校」確認加入狀態。';
  } catch {
    if (!controller.signal.aborted) classError.value = '班級清單暫時無法載入。';
  } finally {
    if (!controller.signal.aborted) classLoading.value = false;
  }
});

async function handleSubmit() {
  if (isSubmitting.value || classLoading.value || invalidClass.value || !title.value.trim()) return;

  if (startDate.value && dueDate.value && dueDate.value < startDate.value) {
    uiStore.showToast('交件日期要在開始日期當天或之後。你可以在「其他設定」調整開始日期。', 'warning');
    return;
  }

  isSubmitting.value = true;
  try {
    const proj = await projectStore.createProject({
      title: title.value.trim(),
      classId: classId.value || null,
      goal: goal.value.trim(),
      description: description.value.trim(),
      startDate: startDate.value,
      dueDate: dueDate.value,
      requireReview: requireReview.value
    });
    uiStore.closeModal();
    if (proj) {
      router.push('/tasks');
    }
  } catch (err: any) {
    uiStore.showToast('建立失敗：' + err.message, 'danger');
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<style scoped>
.project-create-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.checkbox-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.85rem;
  cursor: pointer;
  color: var(--text-secondary);
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  margin-top: 0.5rem;
}
</style>
