<template>
  <ModalWrapper name="modal-blocker-prompt" maxWidth="480px">
    <template #title>
      <span><AppIcon name="warning" /> 告訴組員你需要什麼協助</span>
    </template>

    <form @submit.prevent="handleSubmit" class="blocker-form">
      <p style="font-size: 0.85rem; color: var(--text-muted); line-height: 1.45;">
        說明你卡在哪裡、希望組員怎麼幫忙，大家就知道可以從哪裡開始。
      </p>

      <div class="form-group">
        <label for="blocker-reason" class="form-label">遇到了什麼困難？ *</label>
        <textarea
          id="blocker-reason"
          v-model="reason"
          class="form-textarea"
          rows="3"
          required
          placeholder="例如：訪談時間還沒約好，報告缺少這一段的資料"
        ></textarea>
      </div>

      <div class="form-group">
        <label for="blocker-help" class="form-label">希望組員怎麼幫忙？</label>
        <textarea
          id="blocker-help"
          v-model="needHelpWith"
          class="form-textarea"
          rows="2"
          placeholder="例如：請一位組員幫忙聯絡受訪同學"
        ></textarea>
      </div>

      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" @click="uiStore.closeModal()">
          取消
        </button>
        <button type="submit" class="btn btn-primary" :disabled="isSubmitting">
          送出求助
        </button>
      </div>
    </form>
  </ModalWrapper>
</template>

<script setup lang="ts">
import AppIcon from '../common/AppIcon.vue';
import { ref, watch } from 'vue';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import type { Task } from '../../types';
import ModalWrapper from './ModalWrapper.vue';

const projectStore = useProjectStore();
const uiStore = useUiStore();

const reason = ref('');
const needHelpWith = ref('');
const isSubmitting = ref(false);

watch(() => uiStore.activeModal, (modalName) => {
  if (modalName === 'modal-blocker-prompt') {
    const task = uiStore.modalPayload as Task | null;
    reason.value = task?.blocker?.reason || '';
    needHelpWith.value = task?.blocker?.needHelpWith || '';
  }
});

async function handleSubmit() {
  const task = uiStore.modalPayload as Task | null;
  if (!task) return;
  isSubmitting.value = true;
  try {
    task.status = 'blocked';
    task.blocker = {
      reason: reason.value.trim(),
      needHelpWith: needHelpWith.value.trim(),
      reportedAt: new Date().toISOString(),
      resolved: false
    };
    await projectStore.saveTask(task);
    uiStore.showToast(`任務「${task.title}」已標記為需要協助。`, 'warning');
    uiStore.closeModal();
  } catch (err: any) {
    uiStore.showToast('標記失敗：' + err.message, 'danger');
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<style scoped>
.blocker-form {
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
