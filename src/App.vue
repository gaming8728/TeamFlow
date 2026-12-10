<template>
  <div class="app-root" :class="{
    'app-root--workspace': showNavigation,
    'app-root--sidebar-collapsed': showNavigation && uiStore.isSidebarCollapsed
  }">
    <a v-if="showNavigation" href="#main-content" class="skip-link" :inert="!!uiStore.activeModal">跳至主要內容</a>
    <Navbar v-if="showNavigation" :inert="!!uiStore.activeModal" />

    <!-- Main View Viewport -->
    <main id="main-content" class="app-main" tabindex="-1" :inert="!!uiStore.activeModal">
      <WorkspaceHeader v-if="isWorkspacePage" :class="{ 'project-workspace--tasks': route.name === 'Tasks' }" />
      <div v-if="projectStore.observation && !projectStore.activeProject" class="view-container">
        <p v-if="observationError" role="alert">{{ observationError }}</p>
        <p v-else role="status">載入專題工作區中…</p>
        <RouterLink :to="{ name: 'Schools', query: { class: projectStore.observation.classId } }">返回班級</RouterLink>
      </div>
      <router-view v-else v-slot="{ Component }">
        <Transition name="view-enter" @leave="removeLeavingView">
          <keep-alive exclude="AuthView,SchoolsView,MessagesView">
            <component :is="Component" :key="route.name" />
          </keep-alive>
        </Transition>
      </router-view>
    </main>

    <!-- Global Modals Container -->
    <TaskDetailModal />
    <TaskFormModal />
    <PhaseFormModal />
    <BlockerModal />
    <MemberFormModal />
    <ProjectCreateModal />
    <ProjectJoinModal />
    <ProjectInfoModal />

    <!-- Global Visual Feedbacks -->
    <ToastContainer />
    <ConfettiCanvas />

    <ChatWidget
      v-if="authStore.isLoggedIn && route.name !== 'Auth'"
      id="moru-chat-widget"
      :reminders-paused="!!uiStore.activeModal"
      :class="{ 'chat-widget-above-task': isTaskDetailOpen }"
      :inert="!!uiStore.activeModal && !isTaskDetailOpen"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { api } from './api';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from './stores/auth';
import { useProjectStore } from './stores/project';
import { useUiStore } from './stores/ui';

import Navbar from './components/layout/Navbar.vue';
import WorkspaceHeader from './components/layout/WorkspaceHeader.vue';
import ChatWidget from './components/common/ChatWidget.vue';
import ToastContainer from './components/common/ToastContainer.vue';
import ConfettiCanvas from './components/common/ConfettiCanvas.vue';

// Modals
import TaskDetailModal from './components/modals/TaskDetailModal.vue';
import TaskFormModal from './components/modals/TaskFormModal.vue';
import PhaseFormModal from './components/modals/PhaseFormModal.vue';
import BlockerModal from './components/modals/BlockerModal.vue';
import MemberFormModal from './components/modals/MemberFormModal.vue';
import ProjectCreateModal from './components/modals/ProjectCreateModal.vue';
import ProjectJoinModal from './components/modals/ProjectJoinModal.vue';
import ProjectInfoModal from './components/modals/ProjectInfoModal.vue';

const route = useRoute();
const router = useRouter();
const isWorkspacePage = computed(() => ['Dashboard', 'Tasks', 'MyTasks', 'Kanban', 'Members', 'Settings'].includes(String(route.name)));
const authStore = useAuthStore();
const projectStore = useProjectStore();
const uiStore = useUiStore();
const isTaskDetailOpen = computed(() => uiStore.activeModal === 'modal-task-detail');
const showNavigation = computed(() => authStore.isLoggedIn && route.name !== 'Auth');

function removeLeavingView(_view: Element, done: () => void) {
  // The workspace header follows the new route immediately. Remove the old view in the same update.
  done();
}

watch(
  [() => route.name, () => authStore.isLoggedIn, () => uiStore.pendingProjectInvite],
  ([routeName, isLoggedIn, inviteCode]) => {
    if (routeName === 'Projects' && isLoggedIn && inviteCode) {
      uiStore.openModal('modal-project-join', { inviteCode });
    } else if (routeName !== 'Projects' && uiStore.activeModal === 'modal-project-join') {
      uiStore.closeModal();
    }
  },
  { immediate: true, flush: 'post' }
);

let modalOpener: HTMLElement | null = null;
watch(() => uiStore.activeModal, async (modal, previousModal) => {
  if (modal && !previousModal) {
    const focused = document.activeElement;
    modalOpener = focused instanceof HTMLElement ? focused : null;
  } else if (!modal) {
    const opener = modalOpener;
    modalOpener = null;
    await nextTick();
    if (!uiStore.activeModal && opener?.isConnected) {
      opener.focus({ preventScroll: true });
    }
  }
});

// 2 分鐘無操作自動閒置休眠機制（Idle Tracker）
let idleTimer: any = null;
let isIdle = false;
const IDLE_TIMEOUT_MS = 2 * 60 * 1000; // 2 分鐘

function resetIdleTimer() {
  if (isIdle) {
    // 從閒置中喚醒：若分頁可見且已登入，立即恢復同步並更新資料
    isIdle = false;
    if (!document.hidden && projectPage.value) {
      projectStore.resumeSync();
    }
  }

  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    // 超過 2 分鐘無操作，自動進入休眠狀態並暫停背景連線
    isIdle = true;
    projectStore.stopRealtimeSync();
  }, IDLE_TIMEOUT_MS);
}

const userActivityEvents = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];

const observationError = ref('');
watch([() => route.query.class, () => route.query.observe, () => authStore.isLoggedIn,
  () => ['Tasks', 'Dashboard', 'Kanban', 'Members'].includes(String(route.name))],
async ([classId, projectId, loggedIn, supported], _, onCleanup) => {
  projectStore.observation = null;
  observationError.value = '';
  if (!loggedIn || !supported || typeof classId !== 'string' || typeof projectId !== 'string') return;
  if (uiStore.activeModal) uiStore.closeModal();
  const controller = new AbortController();
  onCleanup(() => {
    controller.abort();
    if (uiStore.activeModal) uiStore.closeModal();
  });
  projectStore.observation = { classId, projectId };
  try {
    const result = await api.observeProjectWorkspace(classId, projectId, controller.signal);
    if (!controller.signal.aborted) projectStore.observation = { classId, projectId, ...result };
  } catch (error) {
    if (!controller.signal.aborted) observationError.value = error instanceof Error ? error.message : '無法載入專題。';
  }
}, { immediate: true, flush: 'sync' });

const defaultObservationQuery = computed(() => isWorkspacePage.value && !route.query.observe
  ? projectStore.observationQueryFor(projectStore.activeProjectId) : undefined);

watch(defaultObservationQuery, query => {
  if (!query) return;
  const currentName = String(route.name);
  const name = ['Tasks', 'Dashboard', 'Kanban', 'Members'].includes(currentName) ? currentName : 'Tasks';
  void router.replace({ name, query: { ...route.query, ...query } });
}, { immediate: true });

const projectPage = computed(() => {
  if (!authStore.isLoggedIn || !route.name || route.name === 'Auth' || route.name === 'MoruConnect') return null;
  return projectStore.observation || defaultObservationQuery.value
    || ['Projects', 'Profile', 'Schools', 'Messages'].includes(String(route.name)) ? 'summary' : 'detail';
});

watch(projectPage, page => {
  projectStore.needsProjectDetails = page === 'detail';
  if (page && !projectStore.shortSync) void projectStore.fetchProjects().catch(error => {
    if (error.name !== 'AbortError') uiStore.showToast('載入專案清單失敗：' + error.message, 'danger');
  });
}, { immediate: true });

const detailProjectId = computed(() => {
  if (projectPage.value !== 'detail') return null;
  return projectStore.projects.find(project => project.id === projectStore.activeProjectId)?.id;
});

watch(detailProjectId, id => {
  if (id) void projectStore.fetchActiveProject(id);
}, { immediate: true });

watch(() => !!projectPage.value, (hasProjectPage) => {
  if (!hasProjectPage) {
    projectStore.stopRealtimeSync();
    return;
  }

  if (!projectStore.shortSync) void projectStore.fetchNotifications();
  void projectStore.startRealtimeSync();
}, { immediate: true });

// 監聽網頁能見度切換：使用者切換分頁或背景時斷開連線，重新切回時自動同步
function handleVisibilityChange() {
  if (document.hidden) {
    projectStore.stopRealtimeSync();
  } else if (projectPage.value) {
    isIdle = false;
    resetIdleTimer();
    projectStore.resumeSync();
  }
}

onMounted(() => {
  document.addEventListener('visibilitychange', handleVisibilityChange);
  userActivityEvents.forEach(evt => window.addEventListener(evt, resetIdleTimer, { passive: true }));
  resetIdleTimer();

});

onUnmounted(() => {
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  userActivityEvents.forEach(evt => window.removeEventListener(evt, resetIdleTimer));
  if (idleTimer) clearTimeout(idleTimer);
  projectStore.stopRealtimeSync();
});
</script>
