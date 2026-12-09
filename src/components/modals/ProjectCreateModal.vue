<template>
  <ModalWrapper name="modal-project-create" maxWidth="520px">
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
          placeholder="例如：智慧校園生活服務 App 專題實作"
        />
      </div>

      <div class="form-group">
        <label for="new-project-goal" class="form-label">專題目標</label>
        <textarea
          id="new-project-goal"
          v-model="goal"
          class="form-textarea"
          rows="3"
          placeholder="例如：讓學生能在兩分鐘內完成教室預約"
        ></textarea>
      </div>

      <div class="form-group">
        <label for="new-project-description" class="form-label">專題簡介</label>
        <textarea id="new-project-description" v-model="description" class="form-textarea" rows="3" placeholder="簡述對象、使用場景與預計交付的內容"></textarea>
      </div>

      <div class="form-row">
        <div class="form-group" style="flex: 1;">
          <label for="new-project-start-date" class="form-label">起始日期</label>
          <input id="new-project-start-date" type="date" v-model="startDate" class="form-input" />
        </div>
        <div class="form-group" style="flex: 1;">
          <label for="new-project-due-date" class="form-label">預計結案日期</label>
          <input id="new-project-due-date" type="date" v-model="dueDate" class="form-input" />
        </div>
      </div>

      <div class="form-group">
        <label class="checkbox-label">
          <input type="checkbox" v-model="requireReview" />
          <span>需要其他組員審核成果後，任務才能完成</span>
        </label>
      </div>

      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" @click="uiStore.closeModal()">
          取消
        </button>
        <button type="submit" class="btn btn-primary" :disabled="isSubmitting">
          {{ isSubmitting ? '建立中…' : '建立專題' }}
        </button>
      </div>
    </form>
  </ModalWrapper>
</template>

<script setup lang="ts">
import AppIcon from '../common/AppIcon.vue';
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import ModalWrapper from './ModalWrapper.vue';

const router = useRouter();
const projectStore = useProjectStore();
const uiStore = useUiStore();

const title = ref('');
const goal = ref('');
const description = ref('');
const startDate = ref(new Date().toISOString().split('T')[0]);
const dueDate = ref('');
const requireReview = ref(true);
const isSubmitting = ref(false);

async function handleSubmit() {
  if (!title.value.trim()) return;

  if (startDate.value && dueDate.value && dueDate.value < startDate.value) {
    uiStore.showToast('⚠️ 預計結案日期不得早於起始日期！請檢查時程設定。', 'warning');
    return;
  }

  isSubmitting.value = true;
  try {
    const proj = await projectStore.createProject({
      title: title.value.trim(),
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

.form-row {
  display: flex;
  gap: 0.85rem;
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
