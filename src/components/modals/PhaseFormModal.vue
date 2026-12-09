<template>
  <ModalWrapper name="modal-phase-form" maxWidth="480px">
    <template #title>
      <span>{{ isEdit ? '編輯分區' : '新增階段分區' }}</span>
    </template>

    <form @submit.prevent="handleSubmit" class="phase-form">
      <div class="form-group">
        <label class="form-label">分區名稱 *</label>
        <input
          type="text"
          v-model="form.title"
          class="form-input"
          required
          placeholder="例如：第一階段：需求分析與原型設計"
        />
      </div>

      <div class="form-group">
        <label class="form-label">分區核心目標</label>
        <input
          type="text"
          v-model="form.goal"
          class="form-input"
          placeholder="說明本階段主要里程碑與產出驗收要點"
        />
      </div>

      <div class="form-group">
        <label class="form-label">顯示排序 (數字越小排越前)</label>
        <input
          type="number"
          v-model.number="form.order"
          class="form-input"
          min="1"
        />
      </div>

      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" @click="uiStore.closeModal()">
          取消
        </button>
        <button type="submit" class="btn btn-primary" :disabled="isSubmitting">
          {{ isSubmitting ? '儲存中...' : (isEdit ? '儲存變更' : '建立分區') }}
        </button>
      </div>
    </form>
  </ModalWrapper>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import type { Phase } from '../../types';
import ModalWrapper from './ModalWrapper.vue';

const projectStore = useProjectStore();
const uiStore = useUiStore();

const isSubmitting = ref(false);

const isEdit = computed(() => {
  return uiStore.activeModal === 'modal-phase-form' && !!uiStore.modalPayload?.id;
});

const form = ref<{ id?: string; title: string; goal: string; order: number }>({
  title: '',
  goal: '',
  order: 1
});

watch(() => uiStore.activeModal, (modalName) => {
  if (modalName === 'modal-phase-form') {
    const payload = uiStore.modalPayload as Partial<Phase> | null;
    if (payload && payload.id) {
      form.value = {
        id: payload.id,
        title: payload.title || '',
        goal: payload.goal || '',
        order: payload.order || 1
      };
    } else {
      const nextOrder = (projectStore.activeProject?.phases.length || 0) + 1;
      form.value = {
        title: '',
        goal: '',
        order: nextOrder
      };
    }
  }
});

async function handleSubmit() {
  isSubmitting.value = true;
  try {
    await projectStore.savePhase(form.value);
    uiStore.closeModal();
  } catch (err: any) {
    uiStore.showToast('操作失敗：' + err.message, 'danger');
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<style scoped>
.phase-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  margin-top: 0.5rem;
}
</style>
