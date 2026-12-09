<template>
  <button v-if="description" type="button" class="btn btn-icon project-info-button"
    :aria-label="`查看「${project.title}」的專題說明`" aria-haspopup="dialog" title="專題說明"
    @click="uiStore.openModal('modal-project-info', { title: project.title, description })">
    <AppIcon name="info" />
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useUiStore } from '../../stores/ui';
import type { Project } from '../../types';
import AppIcon from './AppIcon.vue';

const props = defineProps<{ project: Pick<Project, 'title' | 'description' | 'goal'> }>();
const uiStore = useUiStore();
const description = computed(() => props.project.description?.trim() || props.project.goal?.trim() || '');
</script>
