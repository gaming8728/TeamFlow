import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { api } from '../api';
import { useProjectStore } from './project';
import { useWorkspaceStore } from './workspace';
import type { User } from '../types';

export const useAuthStore = defineStore('auth', () => {
  const currentUser = ref<User | null>(null);
  const token = ref<string | null>(api.getToken());
  const isLoading = ref(false);

  const isLoggedIn = computed(() => !!currentUser.value && !!token.value);

  async function initAuth() {
    const savedToken = api.getToken();
    if (!savedToken) {
      currentUser.value = null;
      return;
    }
    try {
      isLoading.value = true;
      const res = await api.getMe();
      if (res && res.success && res.user) {
        currentUser.value = res.user;
        token.value = savedToken;
      } else {
        currentUser.value = null;
        token.value = null;
        api.setToken(null);
      }
    } catch {
      currentUser.value = null;
      token.value = null;
      api.setToken(null);
    } finally {
      isLoading.value = false;
    }
  }

  async function login(credentials: { email: string; password: string }) {
    api.abortAll();
    const projectStore = useProjectStore();
    projectStore.resetAll();

    isLoading.value = true;
    try {
      const res = await api.login(credentials);
      if (res && res.success) {
        useWorkspaceStore().startSession(res.user.id);
        currentUser.value = res.user;
        token.value = res.token;
        return res;
      }
      throw new Error('登入失敗');
    } finally {
      isLoading.value = false;
    }
  }

  async function register(userData: { name: string; email: string; password: string; avatarColor?: string }) {
    api.abortAll();
    const projectStore = useProjectStore();
    projectStore.resetAll();

    isLoading.value = true;
    try {
      const res = await api.register(userData);
      if (res && res.success) {
        useWorkspaceStore().startSession(res.user.id);
        currentUser.value = res.user;
        token.value = res.token;
        return res;
      }
      throw new Error('註冊失敗');
    } finally {
      isLoading.value = false;
    }
  }

  async function finishGoogleLogin(confirmation?: { password?: string }) {
    api.abortAll();
    useProjectStore().resetAll();
    isLoading.value = true;
    try {
      const { user, token: sessionToken } = await api.finishGoogleLogin(confirmation);
      useWorkspaceStore().startSession(user.id);
      currentUser.value = user;
      token.value = sessionToken;
    } finally {
      isLoading.value = false;
    }
  }

  async function logout() {
    api.abortAll();
    useWorkspaceStore().reset(true);
    const projectStore = useProjectStore();
    projectStore.resetAll();

    try {
      await api.logout();
    } catch {
      // 忽略登出時可能的中止例外
    } finally {
      currentUser.value = null;
      token.value = null;
      api.setToken(null);
    }
  }

  async function updateProfile(data: Partial<User>) {
    const res = await api.updateMe(data);
    if (res && res.success && res.user) {
      currentUser.value = res.user;
    }
    return res;
  }

  async function finishGoogleLink() {
    const { user } = await api.finishGoogleLink();
    if (currentUser.value?.id === user.id) currentUser.value = user;
  }

  async function setInitialPassword(password: string) {
    const { user } = await api.setInitialPassword(password);
    if (currentUser.value?.id === user.id) currentUser.value = user;
  }

  return {
    currentUser,
    token,
    isLoading,
    isLoggedIn,
    initAuth,
    login,
    register,
    finishGoogleLogin,
    logout,
    updateProfile,
    finishGoogleLink,
    setInitialPassword
  };
});
