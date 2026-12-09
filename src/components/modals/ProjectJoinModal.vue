<template>
  <ModalWrapper name="modal-project-join" maxWidth="440px" :dismissible="!isSubmitting">
    <template #title>
      <span><AppIcon name="vpn_key" /> 加入專題</span>
    </template>

    <form @submit.prevent="handleSubmit" class="project-join-form" :aria-busy="isSubmitting">
      <p v-if="uiStore.pendingProjectInvite" class="invite-help">
        已帶入連結中的邀請碼。確認後會以目前登入的帳號加入專題。
      </p>
      <p v-else class="invite-help">
        輸入組長分享的邀請碼，或貼上完整邀請連結。
      </p>

      <div class="form-group">
        <label for="project-join-invite" class="form-label">專題邀請碼 *</label>
        <input
          id="project-join-invite"
          data-initial-focus
          type="text"
          v-model="inviteCode"
          class="form-input"
          :readonly="isSubmitting"
          required
          placeholder="邀請碼或完整連結"
        />
      </div>

      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" :disabled="isSubmitting" @click="uiStore.closeModal()">
          取消
        </button>
        <button type="submit" class="btn btn-primary" :disabled="isSubmitting || !inviteCode.trim()">
          {{ isSubmitting ? '加入中…' : '加入專題' }}
        </button>
      </div>
    </form>
  </ModalWrapper>
</template>

<script setup lang="ts">
import AppIcon from '../common/AppIcon.vue';
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import ModalWrapper from './ModalWrapper.vue';

const router = useRouter();
const projectStore = useProjectStore();
const uiStore = useUiStore();

const inviteCode = ref('');
const isSubmitting = ref(false);

watch([() => uiStore.activeModal, () => uiStore.modalPayload?.inviteCode], ([modal, code]) => {
  if (modal === 'modal-project-join') inviteCode.value = typeof code === 'string' ? code : '';
}, { immediate: true });

async function handleSubmit() {
  const code = inviteCode.value.trim();
  if (!code || isSubmitting.value) return;

  isSubmitting.value = true;
  try {
    const proj = await projectStore.joinProject(code);
    uiStore.closeModal();
    if (proj) {
      void router.push({ name: 'Tasks' });
    }
  } catch (err: any) {
    uiStore.showToast('加入失敗：' + err.message, 'danger');
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<style scoped>
.project-join-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.invite-help {
  font-size: 0.85rem;
  color: var(--text-muted);
  line-height: 1.45;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  margin-top: 0.5rem;
}
</style>
