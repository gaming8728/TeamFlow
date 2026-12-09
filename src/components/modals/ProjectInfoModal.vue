<template>
  <ModalWrapper name="modal-project-info">
    <template #title>專題說明</template>
    <div v-if="info" class="project-info-content">
      <h2>{{ info.title }}</h2>
      <p>{{ info.description }}</p>
    </div>
  </ModalWrapper>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useUiStore } from '../../stores/ui';
import ModalWrapper from './ModalWrapper.vue';

const uiStore = useUiStore();
const info = computed(() => uiStore.activeModal === 'modal-project-info'
  ? uiStore.modalPayload as { title: string; description: string }
  : null);
</script>
