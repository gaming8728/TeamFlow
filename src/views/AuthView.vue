<template>
  <div class="auth-page-container">
    <aside class="auth-editorial">
      <div class="app-brand"><BrandMark show-version /></div>
      <div class="auth-editorial-copy">
        <h2>讓每一份努力，都被看見。</h2>
        <p>和組員一起規劃任務、分享進度，也記下每一次互相幫忙。</p>
        <section class="auth-activity" aria-labelledby="auth-activity-title" aria-live="polite">
          <div class="auth-activity-heading">
            <h3 id="auth-activity-title">團隊協作概況</h3>
            <span v-if="activitySummary">{{ completionRate }}% 完成</span>
            <span v-else>{{ activityUnavailable ? '統計暫時無法載入' : '載入中…' }}</span>
          </div>
          <progress v-if="activitySummary" class="auth-activity-progress" :value="completionRate" max="100"
            aria-label="任務完成率"></progress>
          <div v-else class="auth-activity-progress" aria-hidden="true"></div>
          <dl class="auth-activity-metrics">
            <div><dt>總任務數</dt><dd>{{ formatCount(activitySummary?.totalTasks) }}</dd></div>
            <div><dt>已完成任務</dt><dd>{{ formatCount(activitySummary?.completedTasks) }}</dd></div>
            <div><dt>協作成員</dt><dd>{{ formatCount(activitySummary?.memberCount) }}</dd></div>
          </dl>
        </section>
      </div>
      <div class="auth-editorial-caption"><span>公平分工、智慧協作、共同成長</span><span>{{ year }}</span></div>
    </aside>
    <div class="auth-panel">
      <div class="auth-toolbar">
        <div class="app-brand"><BrandMark show-version /></div>
        <RouterLink :to="{ name: 'Home' }" class="btn btn-secondary btn-sm">了解 TeamFlow</RouterLink>
        <ThemeToggle />
      </div>
      <div class="auth-content">
        <div class="auth-header">
          <h1>{{ linkConfirmation ? '綁定 Google 帳號' : isLoginMode ? '歡迎回到 TeamFlow' : '建立 TeamFlow 帳號' }}</h1>
          <p v-if="!linkConfirmation && !uiStore.pendingProjectInvite" class="auth-subtitle">
            {{ isLoginMode ? '登入後，和同學一起處理報告、作業或專題。' : '註冊後就能建立分組作業，或用邀請碼加入同學的小組。' }}
          </p>
          <p v-if="uiStore.pendingProjectInvite" class="auth-subtitle">登入或註冊後，即可確認是否加入專題。</p>
        </div>

        <!-- Auth Mode Tabs -->
        <div v-if="!linkConfirmation" class="segmented-control auth-tabs" role="group" aria-label="登入或註冊">
          <button
            type="button"
            :aria-pressed="isLoginMode"
            @click="switchMode(true)"
          >
            登入帳號
          </button>
          <button
            type="button"
            :aria-pressed="!isLoginMode"
            @click="switchMode(false)"
          >
            註冊新帳號
          </button>
        </div>

        <div class="card auth-form-card">
          <!-- Login Form -->
          <form v-if="!linkConfirmation && isLoginMode" @submit.prevent="handleLogin" class="auth-form">
            <div class="form-group">
              <label for="login-email" class="form-label">電子信箱</label>
              <input
                id="login-email"
                type="email"
                v-model="loginEmail"
                class="form-input"
                required
                autocomplete="username"
              placeholder="name@teamflow.io"
              />
            </div>

            <div class="form-group">
              <div class="auth-password-heading">
                <label for="login-password" class="form-label">密碼</label>
                <button type="button" class="text-action" @click="uiStore.openModal('modal-account-recovery')">忘記密碼？</button>
              </div>
              <div class="auth-password-control">
                <input id="login-password" :type="showPassword ? 'text' : 'password'" v-model="loginPassword"
                  class="form-input" required autocomplete="current-password" placeholder="請輸入密碼" />
                <button type="button" class="btn btn-icon" :aria-label="showPassword ? '隱藏密碼' : '顯示密碼'"
                  @click="showPassword = !showPassword">
                  <AppIcon :name="showPassword ? 'visibility_off' : 'visibility'" />
                </button>
              </div>
            </div>

            <button
              type="submit"
              class="btn btn-primary btn-block"
              :disabled="authStore.isLoading"
            >
              {{ authStore.isLoading ? '登入驗證中...' : '登入 TeamFlow' }}
            </button>

          </form>

          <!-- Register Form -->
          <form v-if="!linkConfirmation && !isLoginMode" @submit.prevent="handleRegister" class="auth-form">
            <div class="form-group">
              <label for="register-name" class="form-label">真實姓名或稱呼 *</label>
              <input
                id="register-name"
                type="text"
                v-model="regName"
                class="form-input"
                required
                autocomplete="name"
                placeholder="例如：林小明"
              />
            </div>

            <div class="form-group">
              <label for="register-email" class="form-label">電子信箱 (Email) *</label>
              <input
                id="register-email"
                type="email"
                v-model="regEmail"
                class="form-input"
                required
                autocomplete="username"
                placeholder="例如：ming@example.com"
              />
            </div>

            <div class="form-group">
              <label for="register-password" class="form-label">設定密碼 *</label>
              <input
                id="register-password"
                type="password"
                v-model="regPassword"
                class="form-input"
                required
                minlength="6"
                autocomplete="new-password"
                placeholder="至少 6 位字元"
              />
            </div>

            <button
              type="submit"
              class="btn btn-primary btn-block"
              :disabled="authStore.isLoading"
            >
              {{ authStore.isLoading ? '註冊帳號中...' : '完成註冊並登入' }}
            </button>
          </form>

          <template v-if="!linkConfirmation">
            <p class="auth-method-divider">或使用第三方帳號</p>
            <button type="button" class="btn btn-secondary btn-block" :disabled="authStore.isLoading" @click="startGoogleLogin">
              <AppIcon name="person" /> 使用 Google 帳號登入
            </button>
          </template>
          <form v-else class="auth-form" @submit.prevent="handleGoogleLinkConfirmation(true)">
            <p>此 Google 信箱已有 TeamFlow 密碼帳號。是否綁定並登入原帳號？</p>
            <div v-if="linkConfirmation === 'confirm_link_with_password'" class="form-group">
              <label for="google-link-password" class="form-label">原 TeamFlow 帳號的密碼</label>
              <input id="google-link-password" v-model="googleLinkPassword" type="password" class="form-input" autocomplete="current-password" required />
            </div>
            <button type="submit" class="btn btn-primary btn-block" :disabled="confirmationBusy">確認綁定並登入</button>
            <button type="button" class="btn btn-secondary btn-block" :disabled="confirmationBusy" @click="handleGoogleLinkConfirmation(false)">取消</button>
          </form>
        </div>
        <div v-if="!linkConfirmation && isLoginMode" class="demo-quick-fill">
          <span>展示帳號快捷填入：</span>
          <button
            type="button"
            class="btn-demo-pill"
            @click="quickFill('lin@teamflow.app', 'TeamFlow@2026')"
          >
            <strong>林宜靜</strong><span>專案組長</span>
          </button>
          <button
            type="button"
            class="btn-demo-pill"
            @click="quickFill('chang@teamflow.app', 'TeamFlow@2026')"
          >
            <strong>張皓宇</strong><span>組員</span>
          </button>
          <button
            type="button"
            class="btn-demo-pill"
            @click="quickFill('chen@teamflow.app', 'TeamFlow@2026')"
          >
            <strong>陳柏翰</strong><span>組員</span>
          </button>
        </div>
      </div>
    </div>
    <ModalWrapper name="modal-account-recovery" max-width="420px">
      <template #title>忘記密碼</template>
      <p>如果帳號已綁定 Google，可以使用 Google 登入。TeamFlow 目前未提供電子信箱密碼重設。</p>
      <template #footer>
        <button type="button" class="btn btn-secondary" @click="uiStore.closeModal()">返回登入</button>
        <button type="button" class="btn btn-primary" @click="startGoogleLogin">使用 Google 登入</button>
      </template>
    </ModalWrapper>
  </div>
</template>

<script setup lang="ts">
import ThemeToggle from '../components/common/ThemeToggle.vue';
import BrandMark from '../components/common/BrandMark.vue';
import AppIcon from '../components/common/AppIcon.vue';
import ModalWrapper from '../components/modals/ModalWrapper.vue';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api';
import { afterLoginLocation } from '../router/moru-link';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import type { ActivitySummary } from '../types';

defineOptions({ name: 'AuthView' });

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const uiStore = useUiStore();
const year = new Date().getFullYear();
const activitySummary = ref<ActivitySummary | null>(null);
const activityUnavailable = ref(false);
const activityRequest = new AbortController();
const countFormatter = new Intl.NumberFormat('zh-TW');
const completionRate = computed(() => {
  const totals = activitySummary.value;
  return totals?.totalTasks ? Math.round(totals.completedTasks / totals.totalTasks * 100) : 0;
});

function formatCount(value?: number) {
  return value === undefined ? '—' : countFormatter.format(value);
}

onMounted(async () => {
  try {
    activitySummary.value = await api.getActivitySummary(activityRequest.signal);
  } catch {
    if (!activityRequest.signal.aborted) activityUnavailable.value = true;
  }
});

onUnmounted(() => activityRequest.abort());

const isLoginMode = ref(true);

const loginEmail = ref('');
const loginPassword = ref('');
const showPassword = ref(false);

const regName = ref('');
const regEmail = ref('');
const regPassword = ref('');
const googleLinkPassword = ref('');
const confirmationBusy = ref(false);
const linkConfirmation = computed(() => {
  const status = route.query.google;
  return status === 'confirm_link' || status === 'confirm_link_with_password' ? status : null;
});

function startGoogleLogin() {
  window.location.assign('/api/auth/google/start');
}

onMounted(async () => {
  const status = route.query.google;
  if (typeof status !== 'string' || linkConfirmation.value) return;
  await router.replace({ query: {} });
  if (status === 'complete') {
    try {
      await authStore.finishGoogleLogin();
      uiStore.showToast(`歡迎，${authStore.currentUser?.name}！`, 'success');
      await router.replace(afterLoginLocation());
    } catch (error) {
      uiStore.showToast(error instanceof Error ? error.message : 'Google 登入失敗，請重試。', 'danger');
    }
    return;
  }

  const messages = new Map([
    ['unavailable', 'Google 登入尚未設定，請聯絡管理員。'],
    ['email_exists', '此 Email 已有 TeamFlow 帳號。請使用原本的登入方式。'],
    ['unverified', '請使用已驗證電子郵件的 Google 帳號。'],
    ['cancelled', '已取消 Google 登入。'],
    ['invalid_state', 'Google 登入已過期或與目前視窗不符，請重新開始。']
  ]);
  uiStore.showToast(messages.get(status) || 'Google 登入失敗，請重試。', status === 'cancelled' ? 'info' : 'danger');
});

async function handleGoogleLinkConfirmation(confirm: boolean) {
  if (confirmationBusy.value) return;
  confirmationBusy.value = true;
  try {
    if (confirm) {
      await authStore.finishGoogleLogin({ password: googleLinkPassword.value || undefined });
      uiStore.showToast('Google 帳號已綁定，已登入原 TeamFlow 帳號。', 'success');
      await router.replace(afterLoginLocation());
    } else {
      await api.cancelGoogleLoginLink();
      uiStore.showToast('已取消 Google 帳號綁定。', 'info');
    }
  } catch (error) {
    uiStore.showToast(error instanceof Error ? error.message : 'Google 帳號綁定失敗，請重試。', 'danger');
  } finally {
    googleLinkPassword.value = '';
    confirmationBusy.value = false;
    if (!confirm) await router.replace({ query: { ...route.query, google: undefined } });
  }
}

function switchMode(login: boolean) {
  isLoginMode.value = login;
  showPassword.value = false;
  loginPassword.value = '';
  regPassword.value = '';
  // 清理可能殘留的登入錯誤 Toast，避免堆積遮擋操作
  uiStore.toasts = [];
}

function quickFill(email: string, pass: string) {
  loginEmail.value = email;
  loginPassword.value = pass;
}

async function handleLogin() {
  try {
    uiStore.toasts = []; // 清理舊的 Toast
    await authStore.login({
      email: loginEmail.value.trim(),
      password: loginPassword.value
    });
    uiStore.showToast(`歡迎回來，${authStore.currentUser?.name}！👋`, 'success');
    await router.push(afterLoginLocation());
  } catch (err: any) {
    uiStore.showToast('登入失敗：' + err.message, 'danger');
  }
}

async function handleRegister() {
  try {
    uiStore.toasts = []; // 清理舊的 Toast
    await authStore.register({
      name: regName.value.trim(),
      email: regEmail.value.trim(),
      password: regPassword.value
    });
    uiStore.showToast(`註冊成功，歡迎加入 TeamFlow，${authStore.currentUser?.name}！🎉`, 'success');
    await router.push(afterLoginLocation());
  } catch (err: any) {
    uiStore.showToast('註冊失敗：' + err.message, 'danger');
  }
}
</script>
