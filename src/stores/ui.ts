import { readStoredValue, writeStoredValue } from '../utils/browser-storage';
import { defineStore } from 'pinia';
import { ref } from 'vue';

export interface ToastItem {
  id: string;
  message: string;
  type: 'success' | 'warning' | 'danger' | 'info';
  duration?: number;
}

const pendingInviteKey = 'teamflow_pending_project_invite';
const sidebarPreferenceKey = 'teamflow_sidebar_collapsed';

function restoreProjectInvite() {
  try {
    return sessionStorage.getItem(pendingInviteKey) || '';
  } catch {
    return '';
  }
}

export const useUiStore = defineStore('ui', () => {
  const isDark = ref(document.documentElement.dataset.theme === 'dark');
  const isSidebarCollapsed = ref(readStoredValue(sidebarPreferenceKey) === 'true');

  function toggleSidebar() {
    isSidebarCollapsed.value = !isSidebarCollapsed.value;
    writeStoredValue(sidebarPreferenceKey, isSidebarCollapsed.value ? 'true' : null);
  }

  function toggleTheme() {
    isDark.value = !isDark.value;
    const theme = isDark.value ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark.value ? '#101414' : '#F7FAFA');
    writeStoredValue('teamflow_theme', theme);
  }

  const toasts = ref<ToastItem[]>([]);
  const activeModal = ref<string | null>(null);
  const modalPayload = ref<any>(null);
  const projectSearch = ref('');
  const taskSearch = ref('');
  const savedConversationGrade = ref<{ projectId: string; taskId: string | null; submissionId: string } | null>(null);
  const pendingProjectInvite = ref(restoreProjectInvite());

  function setPendingProjectInvite(code: string) {
    pendingProjectInvite.value = code;
    try {
      if (code) sessionStorage.setItem(pendingInviteKey, code);
      else sessionStorage.removeItem(pendingInviteKey);
    } catch {
      // In-memory state still works if browser storage is disabled.
    }
  }

  function showToast(message: string, type: 'success' | 'warning' | 'danger' | 'info' = 'info', duration = 3000) {
    const id = 'toast_' + Math.random().toString(36).substring(2, 9);
    toasts.value.push({ id, message, type, duration });

    setTimeout(() => {
      removeToast(id);
    }, duration);
  }

  function removeToast(id: string) {
    toasts.value = toasts.value.filter(t => t.id !== id);
  }

  function openModal(name: string, payload: any = null) {
    activeModal.value = name;
    modalPayload.value = payload;
  }

  function closeModal() {
    if (activeModal.value === 'modal-project-join') setPendingProjectInvite('');
    activeModal.value = null;
    modalPayload.value = null;
  }

  return {
    isDark,
    toggleTheme,
    isSidebarCollapsed,
    toggleSidebar,
    toasts,
    activeModal,
    modalPayload,
    projectSearch,
    taskSearch,
    savedConversationGrade,
    pendingProjectInvite,
    setPendingProjectInvite,
    showToast,
    removeToast,
    openModal,
    closeModal
  };
});
