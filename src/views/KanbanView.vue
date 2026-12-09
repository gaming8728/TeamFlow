<template>
  <div class="view-container">
    <WorkspaceHeader />
    <KanbanBoard v-if="projectStore.activeProject" />
    <div v-else class="empty-state card">
      <p>請先到「我的專題」選擇或建立專題。</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useProjectStore } from '../stores/project';
import WorkspaceHeader from '../components/layout/WorkspaceHeader.vue';
import KanbanBoard from '../components/kanban/KanbanBoard.vue';

const projectStore = useProjectStore();

</script>
