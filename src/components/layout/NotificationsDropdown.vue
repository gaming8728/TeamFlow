<template>
  <div class="notifications-dropdown card" @click.stop>
    <header class="notif-header">
      <h2><AppIcon name="notifications" /> 訊息中心</h2>
      <button type="button" class="btn btn-icon btn-sm" aria-label="關閉訊息中心" @click="emit('close')"><AppIcon name="close" /></button>
    </header>
    <div class="segmented-control notif-sections" role="group" aria-label="訊息種類">
      <button type="button" :aria-pressed="section === 'notifications'" @click="section = 'notifications'">
        通知 <span v-if="unreadNotifications" class="badge badge-sage">{{ unreadNotifications }}</span>
      </button>
      <button type="button" :aria-pressed="section === 'messages'" @click="section = 'messages'">
        私訊 <span v-if="unreadMessages" class="badge badge-sage">{{ unreadMessages }}</span>
      </button>
    </div>
    <DirectMessagesPanel v-if="section === 'messages'" />
    <div v-else class="notif-list">
      <div v-if="unreadNotifications" class="notif-actions">
        <button type="button" class="btn-mark-all" :disabled="markingRead" @click="markAllRead">通知全標為已讀</button>
      </div>
      <div v-if="!notifications.length" class="notif-empty">
        目前沒有通知
      </div>

      <button
        v-for="notif in notifications"
        :key="notif.id"
        type="button"
        :class="['notif-item', { unread: !notif.isRead }]"
        :aria-disabled="openingNotification || undefined"
        @click="handleNotificationClick(notif)"
      >
        <span class="notif-avatar" aria-hidden="true" :style="{ backgroundColor: notif.senderColor || '#6B8F77' }">
          {{ notif.senderName?.charAt(0) || '通' }}
        </span>
        <span class="notif-content">
          <span class="notif-title">{{ notif.title }}</span>
          <span class="notif-text">{{ notif.content }}</span>
          <span class="notif-time">{{ formatDateTime(notif.createdAt) }}</span>
        </span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import AppIcon from '../common/AppIcon.vue';
import DirectMessagesPanel from './DirectMessagesPanel.vue';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useProjectStore } from '../../stores/project';
import { useUiStore } from '../../stores/ui';
import { formatDateTime, type NotificationItem } from '../../types';

const router = useRouter();
const projectStore = useProjectStore();
const uiStore = useUiStore();

const emit = defineEmits(['close']);
const openingNotification = ref(false);
const markingRead = ref(false);
const notifications = computed(() => projectStore.notifications.filter(notification => !notification.directMessageId));
const unreadNotifications = computed(() => notifications.value.filter(notification => !notification.isRead).length);
const unreadMessages = computed(() => projectStore.notifications.filter(notification => notification.directMessageId && !notification.isRead).length);
const section = ref<'notifications' | 'messages'>(unreadMessages.value && !unreadNotifications.value ? 'messages' : 'notifications');

async function markAllRead() {
  markingRead.value = true;
  try {
    await projectStore.markAllNotificationsRead();
  } catch (error) {
    uiStore.showToast(error instanceof Error ? error.message : '無法將通知標為已讀。', 'danger');
  } finally {
    markingRead.value = false;
  }
}

function handleKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    emit('close');
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown);
});

async function handleNotificationClick(notif: NotificationItem) {
  if (openingNotification.value) return;
  openingNotification.value = true;
  try {
    if (!notif.isRead) await projectStore.markNotificationRead(notif.id);
    if (notif.projectId && (!projectStore.needsProjectDetails || notif.projectId !== projectStore.activeProject?.id)) {
      await projectStore.setActiveProject(notif.projectId);
    }
    if (notif.taskId) {
      const project = projectStore.activeProject;
      const task = project && (!notif.projectId || project.id === notif.projectId)
        ? project.tasks.find(item => item.id === notif.taskId)
        : undefined;
      if (!task) {
        uiStore.showToast('找不到通知對應的任務，任務可能已刪除。', 'warning');
        return;
      }
      await router.push('/board');
      emit('close');
      uiStore.openModal('modal-task-detail', task);
      return;
    }
    emit('close');
  } catch (error) {
    uiStore.showToast(error instanceof Error ? error.message : '無法開啟通知。', 'danger');
  } finally {
    openingNotification.value = false;
  }
}
</script>

<style scoped>
.notifications-dropdown.card {
  position: absolute;
  top: 100%;
  right: 0;
  margin-top: 0.5rem;
  width: min(26rem, calc(100vw - 2 * var(--page-margin)));
  padding: 0;
  box-shadow: var(--shadow-lg);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  background: var(--bg-surface);
  z-index: 1000;
  overflow: hidden;
}

.notif-header h2 { font-size: 0.95rem; font-weight: 600; }
.notif-sections { display: grid; grid-template-columns: 1fr 1fr; margin: 0.625rem 0.75rem; }
.notif-actions { padding: 0.25rem 1rem 0.5rem; text-align: end; }

.notif-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-subtle);
}

.btn-mark-all {
  background: none;
  border: none;
  color: var(--color-sage-dark);
  font-size: 0.75rem;
  cursor: pointer;
}

.btn-mark-all:hover {
  text-decoration: underline;
}

.notif-list {
  max-height: min(380px, 58dvh);
  overflow-y: auto;
}

.notif-empty {
  padding: 2rem 1rem;
  text-align: center;
  color: var(--text-muted);
  font-size: 0.85rem;
}

.notif-item {
  display: flex;
  gap: 0.65rem;
  padding: 0.75rem 1rem;
  width: 100%;
  border: 0;
  border-bottom: 1px solid var(--border-subtle);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
  transition: background 0.15s ease;
}

.notif-item:hover {
  background: var(--bg-subtle);
}

.notif-item:focus-visible {
  outline: 2px solid var(--color-sage-dark);
  outline-offset: -2px;
}

.notif-item.unread {
  background: var(--color-sage-light);
  border-left: 3px solid var(--color-sage);
}

.notif-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  color: white;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.75rem;
  font-weight: 600;
  flex-shrink: 0;
}

.notif-content {
  flex: 1;
  min-width: 0;
}

.notif-title,
.notif-text,
.notif-time {
  display: block;
}

.notif-title {
  font-size: 0.825rem;
  font-weight: 600;
  color: var(--text-main);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.notif-text {
  font-size: 0.775rem;
  color: var(--text-secondary);
  line-height: 1.35;
  margin-top: 0.15rem;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.notif-time {
  font-size: 0.7rem;
  color: var(--text-muted);
  margin-top: 0.25rem;
}
</style>
