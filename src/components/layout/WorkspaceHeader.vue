<template>
  <header class="project-workspace" v-if="projectStore.activeProject">
    <div class="project-workspace-heading">
      <div class="project-workspace-info">
        <div class="project-workspace-title">
          <h1>{{ projectStore.activeProject.title }}</h1>
          <ProjectInfoButton :project="projectStore.activeProject" class="workspace-desktop-info" />
          <span :class="['badge', projectStatus.badgeClass]">{{ projectStatus.label }}</span>
          <span class="mono-metadata" :title="deadlineLabel">{{ progress }}% 完成</span>
          <span v-if="projectStore.observation" class="badge badge-slate">檢視模式</span>
        </div>
      </div>

      <RouterLink v-if="projectStore.observation" class="btn btn-secondary btn-sm"
        :to="{ name: 'Schools', query: { class: projectStore.observation.classId } }">返回班級</RouterLink>
      <div v-else class="project-workspace-actions">
        <button
          type="button"
          class="btn btn-primary btn-sm"
          @click="uiStore.openModal('modal-task-form')"
        >
          <AppIcon name="add" /> 新增任務
        </button>
      </div>
    </div>

    <nav ref="tabBar" class="workspace-tabs" aria-label="專題工作區分頁">
      <RouterLink v-for="tab in visibleTabs" :key="tab.path" :to="{ path: tab.path, query: observationQuery }" class="workspace-tab"
        :class="{ 'workspace-tab-secondary': isSecondaryTab(tab.path) }">
        <AppIcon :name="tab.icon" />
        <span class="workspace-label-full">{{ tab.label }}</span>
        <span class="workspace-label-short">{{ tab.short }}</span>
        <span v-if="tab.path === '/tasks'" class="tab-badge">{{ projectStore.activeProject.tasks.length }}</span>
        <span v-else-if="tab.path === '/my-tasks' && myPendingCount" class="tab-badge">{{ myPendingCount }}</span>
      </RouterLink>
      <details class="workspace-more">
        <summary>更多</summary>
        <div class="card workspace-more-menu">
          <RouterLink v-for="tab in visibleTabs.filter(tab => isSecondaryTab(tab.path))" :key="tab.path"
            :to="{ path: tab.path, query: observationQuery }" class="workspace-tab"
            @click="($event.currentTarget as HTMLElement).closest('details')?.removeAttribute('open')">
            {{ tab.label }}
          </RouterLink>
        </div>
      </details>
    </nav>
    <details v-if="route.name === 'Dashboard'" class="project-workspace-disclosure">
      <summary>專題資訊 <span :class="['badge', projectStatus.badgeClass]">{{ projectStatus.label }}</span></summary>
      <p>{{ progress }}% 完成 <template v-if="deadlineLabel">· {{ deadlineLabel }}</template></p>
    </details>
  </header>
</template>

<script setup lang="ts">
import { computed, ref, watchPostEffect } from 'vue';
import { useRoute } from 'vue-router';
import AppIcon from '../common/AppIcon.vue';
import ProjectInfoButton from '../common/ProjectInfoButton.vue';
import { useAuthStore } from '../../stores/auth';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import { getDaysRemaining } from '../../types';

const authStore = useAuthStore();
const projectStore = useProjectStore();
const uiStore = useUiStore();
const route = useRoute();
const tabBar = ref<HTMLElement | null>(null);

watchPostEffect(() => {
  const path = route.path;
  const bar = tabBar.value;
  if (!bar || !bar.clientWidth || bar.scrollWidth <= bar.clientWidth) return;
  const active = Array.from(bar.querySelectorAll<HTMLAnchorElement>('a')).find(link => link.pathname === path);
  if (!active) return;
  const activeBounds = active.getBoundingClientRect();
  const barBounds = bar.getBoundingClientRect();
  if (activeBounds.left < barBounds.left || activeBounds.right > barBounds.right) {
    bar.scrollLeft += activeBounds.left - barBounds.left - 16;
  }
});

const tabs = [
  { path: '/dashboard', label: '團隊進度', short: '團隊進度', icon: 'dashboard' },
  { path: '/tasks', label: '任務清單', short: '任務清單', icon: 'format_list_bulleted' },
  { path: '/my-tasks', label: '我的任務', short: '我的任務', icon: 'person' },
  { path: '/board', label: '任務看板', short: '任務看板', icon: 'view_kanban' },
  { path: '/members', label: '團隊成員', short: '團隊成員', icon: 'group' },
  { path: '/settings', label: '專題設定', short: '專題設定', icon: 'settings' }
];
const visibleTabs = computed(() => projectStore.observation
  ? tabs.filter(tab => tab.path !== '/settings' && tab.path !== '/my-tasks') : tabs);
const isSecondaryTab = (path: string) => ['/members', '/settings'].includes(path);
const observationQuery = computed(() => projectStore.observation
  ? { observe: projectStore.observation.projectId, class: projectStore.observation.classId } : {});

const projectStatus = computed(() => {
  switch (projectStore.activeProject?.status) {
    case 'archived': return { label: '已封存', badgeClass: 'badge-slate' };
    case 'completed': return { label: '已結案', badgeClass: 'badge-sage' };
    default: return { label: '進行中', badgeClass: 'badge-sage' };
  }
});

const daysRemaining = computed(() => {
  return getDaysRemaining(projectStore.activeProject?.dueDate);
});
const deadlineLabel = computed(() => {
  if (daysRemaining.value === 999) return '';
  return daysRemaining.value >= 0 ? `剩餘 ${daysRemaining.value} 天` : `已超過截止日 ${Math.abs(daysRemaining.value)} 天`;
});
const progress = computed(() => {
  const tasks = projectStore.activeProject?.tasks || [];
  return Math.round(tasks.filter(task => task.status === 'done').length / Math.max(1, tasks.length) * 100);
});

const myPendingCount = computed(() => {
  if (!projectStore.activeProject || !authStore.currentUser) return 0;
  const uid = authStore.currentUser.id;
  return projectStore.activeProject.tasks.filter(t =>
    (t.assigneeId === uid && (t.status === 'todo' || t.status === 'inprogress' || t.status === 'blocked')) ||
    (t.assigneeId !== uid && t.status === 'review')
  ).length;
});
</script>
