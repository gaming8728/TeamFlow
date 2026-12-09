<template>
  <div v-if="authStore.currentUser" class="view-container profile-layout">
    <header class="card profile-header">
      <div class="profile-avatar-container">
        <UserAvatar :name="authStore.currentUser.name" :avatar-url="authStore.currentUser.avatar"
          :avatar-color="authStore.currentUser.avatarColor" size="lg" />
        <button
          type="button"
          class="avatar-upload-badge"
          title="上傳新頭像"
          aria-label="上傳新頭像"
          @click="avatarFileInputRef?.click()"
        >
          <AppIcon name="photo_camera" />
        </button>
        <input
          type="file"
          ref="avatarFileInputRef"
          accept="image/png,image/jpeg,image/webp,image/gif"
          hidden
          @change="handleAvatarFileChange"
        />
      </div>

      <div class="profile-info-wrap">
        <div class="profile-name-row">
          <h1 class="profile-name">{{ authStore.currentUser.name }}</h1>
          <span v-if="projectStore.projects.length" class="badge badge-sage">
            {{ projectStore.projects.some(project => project.createdBy === authStore.currentUser?.id) ? '專案組長' : '協作成員' }}
          </span>
        </div>
        <div class="profile-email">{{ authStore.currentUser.email }}</div>
        <div v-if="authStore.currentUser.role" class="profile-email">{{ authStore.currentUser.role }}</div>
      </div>

      <button
        type="button"
        class="btn btn-secondary btn-sm profile-edit"
        aria-label="編輯個人檔案"
        @click="uiStore.openModal('modal-member-form', { isGlobal: true })"
      >
        <AppIcon name="edit" /> <span>編輯個人檔案</span>
      </button>
    </header>

    <div class="profile-columns">
      <div class="profile-main-column">
        <section class="card profile-skills" aria-labelledby="profile-schools-title">
          <div class="profile-skills-heading">
            <h2 id="profile-schools-title">學校身分</h2>
            <RouterLink :to="{ name: 'Schools' }" class="text-action">前往學校</RouterLink>
          </div>
          <ul v-if="schoolMemberships.length">
            <li v-for="school in schoolMemberships" :key="school.id">
              <span>{{ school.name }}</span>
              <span class="badge badge-sage">{{ SCHOOL_ROLE_LABELS[school.role] }}</span>
            </li>
          </ul>
          <p v-else>{{ schoolStatus }}</p>
        </section>
        <div class="profile-details-grid">
          <div class="card detail-box">
            <div class="detail-label">每週可投入時間</div>
            <div class="detail-val">{{ authStore.currentUser.weeklyCapacityHours ?? 15 }} <small>hr / 週</small></div>
          </div>

          <div class="card detail-box">
            <div class="detail-label">參與專案總數</div>
            <div class="detail-val">{{ projectStore.projects.length }} <small>個專案</small></div>
          </div>
        </div>

        <section class="card profile-skills" aria-labelledby="profile-skills-title">
          <div class="profile-skills-heading">
            <h2 id="profile-skills-title">專業技能與個人特長</h2>
            <span class="mono-metadata">熟練度 1–5</span>
          </div>
          <ul v-if="authStore.currentUser.skills?.length">
            <li v-for="(skill, idx) in authStore.currentUser.skills" :key="idx">
              <span>{{ parseSkill(skill).name }}</span>
              <span v-if="parseSkill(skill).level" class="badge badge-sage" :aria-label="`熟練度 ${parseSkill(skill).level} 級，共 5 級`">
                <span class="profile-skill-meter" aria-hidden="true">
                  <i v-for="step in 5" :key="step" :class="{ 'is-filled': step <= (parseSkill(skill).level ?? 0) }"></i>
                </span>
                {{ parseSkill(skill).level }}/5
              </span>
            </li>
          </ul>
          <p v-else>尚未填寫專業技能。</p>
        </section>
      </div>

      <div class="card profile-access-card">
        <h2>登入方式與帳號授權</h2>
        <section class="profile-account-access profile-access-item" aria-labelledby="profile-account-title">
          <div class="profile-account-row">
            <div>
              <h3 id="profile-account-title">Google 帳號綁定</h3>
              <p>{{ authStore.currentUser.googleLinked ? '已綁定 Google 帳號' : '尚未綁定 Google 帳號' }}</p>
            </div>
            <button v-if="!authStore.currentUser.googleLinked" type="button" class="btn btn-secondary btn-sm" :disabled="accountBusy" @click="handleGoogleLink">
              綁定帳號
            </button>
          </div>
        </section>
        <section class="profile-account-access profile-access-item" aria-labelledby="profile-password-title">
          <div class="profile-account-row">
            <div>
              <h3 id="profile-password-title">Email 登入密碼</h3>
              <p :class="{ 'password-is-set': authStore.currentUser.hasPassword }">
                {{ authStore.currentUser.hasPassword ? '已設定安全密碼' : '尚未設定密碼' }}
              </p>
            </div>
            <AppIcon v-if="authStore.currentUser.hasPassword" name="verified" class="password-is-set" />
          </div>
          <form v-if="!authStore.currentUser.hasPassword && authStore.currentUser.googleLinked"
            class="profile-password-form" @submit.prevent="handleSetPassword">
            <p class="profile-password-status">設定密碼後，也可以用上方的 Email 登入。</p>
            <label for="profile-new-password" class="form-label">設定登入密碼</label>
            <input id="profile-new-password" v-model="newPassword" class="form-input" type="password" autocomplete="new-password" minlength="6" required />
            <label for="profile-confirm-password" class="form-label">確認密碼</label>
            <input id="profile-confirm-password" v-model="confirmPassword" class="form-input" type="password" autocomplete="new-password" minlength="6" required />
            <button type="submit" class="btn btn-primary btn-sm" :disabled="accountBusy">儲存登入密碼</button>
          </form>
        </section>

        <section class="profile-account-access profile-access-item" aria-labelledby="profile-moru-title" :aria-busy="moruBusy">
          <div class="profile-account-row">
            <div>
              <h3 id="profile-moru-title">Moru 授權狀態</h3>
              <p v-if="moruStatus" role="status">
                {{ moruStatus.linked ? '已授權 Moru' : moruStatus.pending ? '有未完成的 Moru 授權' : '尚未授權 Moru 串接' }}
              </p>
              <p v-else-if="moruBusy" role="status">正在讀取授權狀態…</p>
            </div>
            <button v-if="moruStatus?.linked || moruStatus?.pending" type="button" class="btn btn-danger btn-sm"
                    :disabled="moruBusy" @click="handleMoruRevoke">
              {{ moruBusy ? '解除中…' : '解除授權' }}
            </button>
            <button v-else-if="moruError && !moruStatus" type="button" class="btn btn-secondary btn-sm"
                    :disabled="moruBusy" @click="loadMoruStatus">
              重新讀取
            </button>
            <a v-else-if="moruStatus" :href="moruUrl" target="_blank" rel="noopener noreferrer"
              class="btn btn-secondary btn-sm" aria-label="前往 Moru 進行授權（另開視窗）">前往授權</a>
          </div>
          <p v-if="moruStatus?.linked || moruStatus?.pending" class="profile-password-status">
            解除後，Moru 需要重新取得授權才能查詢你的專題或提交評分。
          </p>
          <p v-if="moruError" class="conversation-error" role="alert">{{ moruError }}</p>
        </section>

        <div class="profile-footer-actions">
          <button type="button" class="btn btn-danger btn-sm" @click="handleLogout">
            <AppIcon name="logout" /> 登出此帳號
          </button>
        </div>
      </div>
    </div>

    <section class="card profile-projects" aria-labelledby="profile-projects-title">
      <h2 id="profile-projects-title">我所參與的專案清單</h2>

      <div v-if="projectStore.projects.length === 0" class="empty-list">
        尚未加入任何專案
      </div>

      <div v-else class="project-items-list">
        <div
          v-for="project in projectStore.projects"
          :key="project.id"
          class="project-item-row"
        >
          <div class="overview-project-name">
            <span class="overview-project-icon"><AppIcon name="folder_open" /></span>
            <div>
              <strong>{{ project.title }}</strong>
              <small>{{ project.members.length }} 位成員 · {{ project.taskCount ?? project.tasks.length }} 項任務</small>
            </div>
          </div>

          <button type="button" class="btn btn-secondary btn-sm" @click="handleSelectProject(project.id)">進入工作區</button>
        </div>
      </div>
    </section>

  </div>
</template>

<script setup lang="ts">
import { onActivated, onDeactivated, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api';
import { useAuthStore } from '../stores/auth';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import { SCHOOL_ROLE_LABELS, type MoruLinkStatus, type SchoolMembership } from '../types';
import AppIcon from '../components/common/AppIcon.vue';
import UserAvatar from '../components/common/UserAvatar.vue';
import { moruUrl } from '../utils/moru';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const projectStore = useProjectStore();
const uiStore = useUiStore();

const avatarFileInputRef = ref<HTMLInputElement | null>(null);
const accountBusy = ref(false);
const newPassword = ref('');
const confirmPassword = ref('');
const moruStatus = ref<MoruLinkStatus | null>(null);
const moruBusy = ref(false);
const moruError = ref('');
const schoolMemberships = ref<SchoolMembership[]>([]);
const schoolStatus = ref('載入學校身分中…');
const profileActive = ref(false);

onActivated(() => { profileActive.value = true; });
onDeactivated(() => { profileActive.value = false; });

watch([profileActive, () => authStore.currentUser?.id], async ([active, userId], _, onCleanup) => {
  schoolMemberships.value = [];
  if (!active || !userId) return;
  schoolStatus.value = '載入學校身分中…';
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  try {
    const { schools } = await api.listSchools(controller.signal);
    if (controller.signal.aborted) return;
    schoolMemberships.value = schools;
    schoolStatus.value = '尚未加入學校。';
  } catch {
    if (!controller.signal.aborted) schoolStatus.value = '暫時無法載入學校身分。';
  }
}, { immediate: true });

async function loadMoruStatus() {
  if (moruBusy.value) return;
  moruBusy.value = true;
  moruError.value = '';
  try {
    moruStatus.value = await api.getMoruLinkStatus();
  } catch (error) {
    moruError.value = error instanceof Error ? error.message : '無法取得 Moru 授權狀態。';
  } finally {
    moruBusy.value = false;
  }
}

async function handleMoruRevoke() {
  if (moruBusy.value || !window.confirm('確定要解除 Moru 授權嗎？之後可以再從 Moru 重新連結。')) return;
  moruBusy.value = true;
  moruError.value = '';
  try {
    moruStatus.value = await api.revokeMoruLink();
    uiStore.showToast('已解除 Moru 授權。', 'success');
  } catch (error) {
    moruError.value = error instanceof Error ? error.message : '無法解除 Moru 授權，請稍後再試。';
  } finally {
    moruBusy.value = false;
  }
}

async function handleGoogleLink() {
  if (accountBusy.value) return;
  accountBusy.value = true;
  try {
    const { url } = await api.startGoogleLink();
    window.location.assign(url);
  } catch (error) {
    uiStore.showToast(error instanceof Error ? error.message : '無法開始 Google 綁定。', 'danger');
    accountBusy.value = false;
  }
}

onMounted(async () => {
  void loadMoruStatus();
  const status = route.query.google_link;
  if (typeof status !== 'string') return;
  accountBusy.value = true;
  try {
    if (status === 'complete') {
      await authStore.finishGoogleLink();
      uiStore.showToast('Google 帳號已綁定，下次可用 Google 登入。', 'success');
    } else {
      const messages = new Map([
        ['cancelled', '已取消 Google 帳號綁定。'],
        ['invalid_state', 'Google 綁定已過期，請重新開始。'],
        ['unverified', '請選擇已驗證電子郵件的 Google 帳號。']
      ]);
      uiStore.showToast(messages.get(status) || 'Google 帳號綁定失敗，請重試。', status === 'cancelled' ? 'info' : 'danger');
    }
  } catch (error) {
    uiStore.showToast(error instanceof Error ? error.message : 'Google 帳號綁定失敗。', 'danger');
  } finally {
    accountBusy.value = false;
    await router.replace({ query: { ...route.query, google_link: undefined } });
  }
});

async function handleSetPassword() {
  if (accountBusy.value) return;
  if (newPassword.value !== confirmPassword.value) {
    uiStore.showToast('兩次輸入的密碼不一致。', 'warning');
    return;
  }
  accountBusy.value = true;
  try {
    await authStore.setInitialPassword(newPassword.value);
    newPassword.value = '';
    confirmPassword.value = '';
    uiStore.showToast('已設定登入密碼。現在也可以用 Email 和密碼登入。', 'success');
  } catch (error) {
    uiStore.showToast(error instanceof Error ? error.message : '無法設定登入密碼。', 'danger');
  } finally {
    accountBusy.value = false;
  }
}

function handleAvatarFileChange(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    uiStore.showToast('請選擇常見圖片格式 (PNG, JPG, WebP, GIF)！', 'warning');
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    uiStore.showToast('圖片大小請勿超過 2MB！', 'warning');
    return;
  }

  const reader = new FileReader();
  reader.onload = async () => {
    const dataUrl = reader.result as string;
    try {
      await authStore.updateProfile({ avatar: dataUrl });
      uiStore.showToast('個人頭像上傳成功！全站各處已同步更新。✨', 'success');
    } catch (err: any) {
      uiStore.showToast('頭像更新失敗：' + err.message, 'danger');
    }
  };
  reader.readAsDataURL(file);
}

function parseSkill(skill: any): { name: string; level?: number | null } {
  if (!skill) return { name: '' };
  if (typeof skill === 'object' && skill !== null) {
    return { name: skill.name || '', level: skill.level || null };
  }
  if (typeof skill === 'string') {
    const trimmed = skill.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const obj = JSON.parse(trimmed);
        if (obj && typeof obj === 'object') {
          return { name: obj.name || trimmed, level: obj.level || null };
        }
      } catch {}
    }
    return { name: trimmed, level: null };
  }
  return { name: String(skill), level: null };
}

function handleSelectProject(id: string) {
  projectStore.setActiveProject(id);
  void router.push({ name: 'Tasks' });
}

async function handleLogout() {
  await authStore.logout();
  router.push('/login');
  uiStore.showToast('已成功登出系統！', 'info');
}
</script>
