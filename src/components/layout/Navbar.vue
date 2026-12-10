<template>
  <div class="shell-navigation">
    <aside id="desktop-sidebar" class="shell-sidebar" aria-label="桌面側邊欄">
      <div class="shell-sidebar-header">
        <RouterLink class="app-brand" to="/projects" aria-label="TeamFlow 我的專題" title="TeamFlow 我的專題"><BrandMark show-version /></RouterLink>
        <button type="button" class="btn btn-icon shell-sidebar-toggle"
          :aria-label="sidebarToggleLabel" :title="sidebarToggleLabel" :aria-expanded="!uiStore.isSidebarCollapsed"
          aria-controls="desktop-sidebar" @click="uiStore.toggleSidebar">
          <AppIcon :name="uiStore.isSidebarCollapsed ? 'chevron_right' : 'chevron_left'" />
        </button>
      </div>
      <div class="shell-sidebar-scroll">
        <nav class="shell-primary-nav" aria-label="主要導覽">
          <RouterLink
            v-for="item in navigation" :key="item.to" :to="item.to" class="shell-link"
            :class="{ 'is-active': (item.to === '/tasks' && isWorkspace) || (item.to === '/schools' && route.name === 'SchoolProject') }"
            :aria-label="navigationLabel(item)" :title="uiStore.isSidebarCollapsed ? item.label : undefined"
          >
            <AppIcon :name="item.icon" /> <span class="shell-link-label">{{ item.label }}</span>
            <span v-if="item.to === '/messages' && projectStore.unreadDirectMessageCount" class="shell-chat-count" aria-hidden="true">{{ projectStore.unreadDirectMessageCount }}</span>
          </RouterLink>
        </nav>

        <section v-if="quickProjects.length" class="shell-quick-projects" aria-labelledby="quick-projects-title">
          <h2 id="quick-projects-title">釘選專題</h2>
          <button v-for="project in quickProjects" :key="project.id" type="button" class="shell-link"
            :aria-current="isWorkspace && project.id === (projectStore.observation?.projectId ?? projectStore.activeProjectId) ? 'true' : undefined"
            :title="project.title" @click="openProject(project.id)">
            <span class="shell-project-dot" aria-hidden="true"></span>
            <span class="shell-truncate">{{ project.title }}</span>
          </button>
        </section>
      </div>

      <div v-if="authStore.currentUser" class="shell-sidebar-footer">
        <div class="shell-account">
          <RouterLink to="/profile" class="shell-account-link" aria-label="我的個人中心" :title="authStore.currentUser.name">
            <UserAvatar :name="authStore.currentUser.name" :avatar-url="authStore.currentUser.avatar"
              :avatar-color="authStore.currentUser.avatarColor" />
            <span class="shell-account-info">
              <strong class="shell-truncate">{{ authStore.currentUser.name }}</strong>
              <small v-if="accountRole">{{ accountRole }}</small>
            </span>
          </RouterLink>
          <button type="button" class="btn btn-icon" aria-label="登出" title="登出" @click="handleLogout">
            <AppIcon name="logout" />
          </button>
        </div>
        <WorkspaceSwitcher />
      </div>
    </aside>

    <header class="shell-topbar">
      <div class="shell-breadcrumb">
        <span v-if="!isWorkspace" class="brand-mark shell-mobile-brand"><AppIcon name="layers" /></span>
        <RouterLink v-if="isWorkspace" :to="projectStore.observation ? { name: 'Schools', query: { class: projectStore.observation.classId } } : '/projects'" class="shell-back-link"
          :aria-label="projectStore.observation ? '返回班級' : '返回我的專題'">
          <AppIcon name="arrow_back" /><span>我的專題</span>
        </RouterLink>
        <AppIcon v-if="isWorkspace" name="chevron_right" class="shell-crumb-divider" />
        <span class="shell-truncate">{{ title }}</span>
        <ProjectInfoButton v-if="isWorkspace && projectStore.activeProject"
          :project="projectStore.activeProject" class="shell-project-info" />
      </div>

      <div class="shell-tools">
        <div v-if="route.name === 'Projects' || isWorkspace" class="shell-search"
          :class="{ 'shell-search--open': searchOpen, 'shell-search--workspace': isWorkspace }">
          <AppIcon name="search" />
          <input ref="searchInput" v-model="searchText" type="search"
            :aria-label="searchLabel" :placeholder="`${searchLabel}…`" @keydown.esc.stop="closeSearch" />
          <kbd aria-hidden="true">{{ searchShortcut }}</kbd>
        </div>
        <button v-if="route.name === 'Projects'" ref="searchButton" type="button" class="btn btn-icon shell-search-toggle"
          :aria-label="searchOpen ? '關閉搜尋' : '搜尋專題'" :aria-expanded="searchOpen"
          @click="searchOpen ? closeSearch() : focusSearch()">
          <AppIcon :name="searchOpen ? 'close' : 'search'" />
        </button>
        <ThemeToggle />
        <button v-if="isWorkspace && projectStore.activeProject && !projectStore.observation" type="button" class="btn btn-primary shell-mobile-create"
          aria-label="新增任務" @click="uiStore.openModal('modal-task-form')">
          <AppIcon name="add" />
        </button>
        <div class="shell-notifications">
          <button ref="notificationButton" type="button" class="btn btn-icon shell-notification-button"
            :aria-label="projectStore.unreadNotificationCount ? `通知中心，${projectStore.unreadNotificationCount} 則未讀` : '通知中心'"
            :aria-expanded="isNotifOpen" @click="isNotifOpen = !isNotifOpen">
            <AppIcon name="notifications" />
            <span v-if="projectStore.unreadNotificationCount" class="shell-notification-count">
              {{ projectStore.unreadNotificationCount }}
            </span>
          </button>
          <NotificationsDropdown v-if="isNotifOpen" @close="closeNotifications" />
        </div>
      </div>
    </header>

    <nav class="shell-mobile-nav" aria-label="主要導覽">
      <WorkspaceSwitcher />
      <RouterLink v-for="item in navigation" :key="item.to" :to="item.to"
        :aria-label="navigationLabel(item)"
        :class="{ 'is-active': item.to === '/tasks' && isWorkspace }">
        <AppIcon :name="item.icon" /> {{ item.to === '/tasks' ? '工作區' : item.label }}
        <span v-if="item.to === '/messages' && projectStore.unreadDirectMessageCount" class="shell-chat-count" aria-hidden="true">{{ projectStore.unreadDirectMessageCount }}</span>
      </RouterLink>
    </nav>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useOpenProjectWorkspace } from '../../router/project-workspace';
import { useAuthStore } from '../../stores/auth';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import AppIcon from '../common/AppIcon.vue';
import ProjectInfoButton from '../common/ProjectInfoButton.vue';
import BrandMark from '../common/BrandMark.vue';
import ThemeToggle from '../common/ThemeToggle.vue';
import UserAvatar from '../common/UserAvatar.vue';
import NotificationsDropdown from './NotificationsDropdown.vue';
import WorkspaceSwitcher from './WorkspaceSwitcher.vue';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const projectStore = useProjectStore();
const uiStore = useUiStore();
const sidebarToggleLabel = computed(() => uiStore.isSidebarCollapsed ? '展開側邊欄' : '收合側邊欄');

const navigation = [
  { to: '/projects', icon: 'folder_open', label: '我的專題' },
  { to: '/tasks', icon: 'view_kanban', label: '專題工作區' },
  { to: '/messages', icon: 'chat_bubble_outline', label: '聊天' },
  { to: '/schools', icon: 'groups', label: '學校' },
  { to: '/profile', icon: 'person', label: '個人中心' }
];
function navigationLabel(item: (typeof navigation)[number]) {
  const count = projectStore.unreadDirectMessageCount;
  return item.to === '/messages' && count ? `聊天，${count} 則未讀` : item.label;
}
const isWorkspace = computed(() => ['Kanban', 'Tasks', 'Dashboard', 'MyTasks', 'Members', 'Settings'].some(name => route.name === name));
const title = computed(() => {
  if (isWorkspace.value) return projectStore.activeProject?.title || '專題工作區';
  if (route.name === 'Profile') return '個人中心';
  if (route.name === 'Messages') return '聊天';
  if (route.name === 'Schools' || route.name === 'SchoolProject') return '學校';
  if (route.name === 'MoruConnect') return 'Moru 授權';
  return '我的專題';
});
const quickProjects = computed(() => projectStore.workspaceProjects.filter(project => projectStore.pinnedProjectIds.includes(project.id)));
const accountRole = computed(() => {
  if (isWorkspace.value && projectStore.activeProject) return projectStore.isLeader ? '專案組長' : '協作成員';
  if (!projectStore.workspaceProjects.length) return '';
  return projectStore.workspaceProjects.some(project => project.createdBy === authStore.currentUser?.id) ? '專案組長' : '協作成員';
});

const searchLabel = computed(() => isWorkspace.value ? '搜尋任務編號、標題或說明' : '搜尋專題名稱');
const searchShortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';
const searchText = computed({
  get: () => isWorkspace.value ? uiStore.taskSearch : uiStore.projectSearch,
  set(value: string) {
    if (isWorkspace.value) {
      uiStore.taskSearch = value;
      if (route.name !== 'Tasks' || route.query.phase) {
        const { phase, ...query } = route.query;
        void router.push({ name: 'Tasks', query });
      }
    } else {
      uiStore.projectSearch = value;
    }
  }
});

const isNotifOpen = ref(false);
const notificationButton = ref<HTMLButtonElement | null>(null);
const searchButton = ref<HTMLButtonElement | null>(null);
const searchInput = ref<HTMLInputElement | null>(null);
const searchOpen = ref(false);

watch(() => route.name, () => {
  isNotifOpen.value = false;
  searchOpen.value = false;
  if (route.name !== 'Projects') uiStore.projectSearch = '';
  if (!isWorkspace.value) uiStore.taskSearch = '';
});

function closeNotifications() {
  isNotifOpen.value = false;
  notificationButton.value?.focus();
}

async function focusSearch() {
  searchOpen.value = true;
  await nextTick();
  searchInput.value?.focus();
}

function closeSearch() {
  searchOpen.value = false;
  if (isWorkspace.value) uiStore.taskSearch = '';
  else uiStore.projectSearch = '';
  if (searchButton.value?.getClientRects().length) searchButton.value.focus();
}

function handleShortcut(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k'
    && (route.name === 'Projects' || isWorkspace.value) && !uiStore.activeModal
    && (route.name === 'Projects' || window.matchMedia('(min-width: 901px)').matches)) {
    event.preventDefault();
    void focusSearch();
  }
}

onMounted(() => window.addEventListener('keydown', handleShortcut));
onUnmounted(() => window.removeEventListener('keydown', handleShortcut));

const openProject = useOpenProjectWorkspace();

async function handleLogout() {
  await authStore.logout();
  await router.push('/login');
  uiStore.showToast('您已成功安全登出！', 'info');
}
</script>
