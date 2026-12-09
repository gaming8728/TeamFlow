<template>
  <div class="view-container">
    <WorkspaceHeader />

    <div v-if="projectStore.activeProject" class="settings-content">
      <!-- Project Basic Settings -->
      <div class="settings-card card">
        <div class="settings-heading">
          <h3 class="settings-section-title">基本資訊設定</h3>
          <button type="button" class="btn btn-secondary btn-sm"
            :aria-pressed="projectStore.pinnedProjectIds.includes(projectStore.activeProject.id)"
            @click="projectStore.toggleProjectPin(projectStore.activeProject.id)">
            <AppIcon name="push_pin" />
            {{ projectStore.pinnedProjectIds.includes(projectStore.activeProject.id) ? '取消釘選' : '釘選專案' }}
          </button>
        </div>
        <form @submit.prevent="handleSaveBasicSettings" class="settings-form">
          <div class="form-group">
            <label for="project-settings-title" class="form-label">專案名稱</label>
            <input id="project-settings-title" type="text" v-model="form.title" class="form-input" required :disabled="!isLeader" />
          </div>
          <div class="form-group">
            <label for="project-settings-invite" class="form-label">專案邀請碼</label>
            <input id="project-settings-invite" class="form-input settings-invite-input" type="text"
              :value="projectStore.activeProject.inviteCode || '尚未生成'" readonly />
          </div>

          <div class="form-group">
            <label for="project-settings-goal" class="form-label">專案目標</label>
            <textarea id="project-settings-goal" v-model="form.goal" class="form-textarea" rows="3" :disabled="!isLeader"></textarea>
          </div>

          <div class="form-group">
            <label for="project-settings-description" class="form-label">專案簡介</label>
            <textarea id="project-settings-description" v-model="form.description" class="form-textarea" rows="3" :disabled="!isLeader"></textarea>
          </div>

          <div class="form-row">
            <div class="form-group" style="flex: 1;">
              <label for="project-settings-start-date" class="form-label">起始日期</label>
              <input id="project-settings-start-date" type="date" v-model="form.startDate" class="form-input" :disabled="!isLeader" />
            </div>
            <div class="form-group" style="flex: 1;">
              <label for="project-settings-due-date" class="form-label">預計結案日期</label>
              <input id="project-settings-due-date" type="date" v-model="form.dueDate" class="form-input" :disabled="!isLeader" />
            </div>
          </div>

          <div class="form-group">
            <label class="checkbox-label">
              <input type="checkbox" v-model="form.requireReview" :disabled="!isLeader" />
              <span>需要其他組員審核成果後，任務才能完成</span>
            </label>
          </div>

          <div v-if="isLeader" style="display: flex; justify-content: flex-end;">
            <button type="submit" class="btn btn-primary btn-sm" :disabled="isSaving">
              儲存變更
            </button>
          </div>
        </form>
      </div>

      <!-- Invite Code & Sharing -->
      <div class="settings-card card">
        <h3 class="settings-section-title"><AppIcon name="vpn_key" /> 邀請組員</h3>
        <p style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 0.85rem;">
          分享邀請碼或連結，組員登入後即可確認加入專案。
        </p>

        <div class="invite-code-box">
          <span class="code-text">{{ projectStore.activeProject.inviteCode || '尚未生成' }}</span>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="!projectStore.activeProject.inviteCode || isResettingInvite" @click="copyInvite('code')">
            <AppIcon name="list_alt" /> 複製邀請碼
          </button>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="!projectStore.activeProject.inviteCode || isResettingInvite" @click="copyInvite('link')">
            <AppIcon name="link" /> 複製邀請連結
          </button>
          <button v-if="isLeader" type="button" class="btn btn-subtle btn-sm" :disabled="isResettingInvite" @click="resetInviteCode">
            {{ isResettingInvite ? '重新生成中…' : '重新生成邀請碼' }}
          </button>
        </div>
      </div>

      <!-- Danger Zone -->
      <div v-if="isLeader" class="settings-card card danger-card">
        <h3 class="settings-section-title" style="color: var(--color-rose-dark);"><AppIcon name="warning" /> 專案狀態維護與危險區域</h3>
        
        <!-- 封存專案功能按鈕 (需求 6) -->
        <div class="danger-action-row" style="display: flex; justify-content: space-between; align-items: center; padding: 0.85rem 0; border-bottom: 1px dashed var(--border-subtle); margin-bottom: 0.85rem;">
          <div>
            <strong style="color: var(--text-main);">{{ isArchived ? '恢復專案運作' : '封存此專案' }}</strong>
            <p style="font-size: 0.8rem; color: var(--text-muted); margin: 0.2rem 0 0 0;">
              {{ isArchived ? '目前專案處於已封存狀態，點擊可恢復為進行中。' : '封存後此專案將移至我的專題的「已封存」分區，仍保留所有歷史紀錄。' }}
            </p>
          </div>
          <button
            type="button"
            :class="['btn', 'btn-sm', isArchived ? 'btn-primary' : 'btn-secondary']"
            @click="handleToggleArchive"
          >
            {{ isArchived ? '解除封存' : '封存專案' }}
          </button>
        </div>

        <p style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 1rem;">
          刪除專案將永久清除專案內的所有階段分區、任務卡片、檢驗清單與討論留言，此操作無法復原。
        </p>
        <button type="button" class="btn btn-danger btn-sm" @click="handleDeleteProject">
          <AppIcon name="delete" /> 永久刪除此專案
        </button>
      </div>
      <div v-else class="settings-card card danger-card">
        <h3 class="settings-section-title">專案成員資格</h3>
        <p class="settings-action-description">退出後，你將失去此專案的存取權限。你主責的未完成任務會回到「待分派」。</p>
        <button type="button" class="btn btn-danger btn-sm" :disabled="isLeaving" @click="handleLeaveProject">
          <AppIcon name="logout" /> {{ isLeaving ? '正在退出…' : '退出專案' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import AppIcon from '../components/common/AppIcon.vue';
import { ref, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import WorkspaceHeader from '../components/layout/WorkspaceHeader.vue';

const router = useRouter();
const projectStore = useProjectStore();
const uiStore = useUiStore();

const isLeader = computed(() => projectStore.isLeader);
const isArchived = computed(() => projectStore.activeProject?.status === 'archived');
const isSaving = ref(false);
const isResettingInvite = ref(false);
const isLeaving = ref(false);

const form = ref({
  title: '',
  goal: '',
  description: '',
  startDate: '',
  dueDate: '',
  requireReview: true
});

watch(() => projectStore.activeProject, (proj) => {
  if (proj) {
    form.value = {
      title: proj.title || '',
      goal: proj.goal ?? proj.description ?? '',
      description: proj.description ?? '',
      startDate: proj.startDate || '',
      dueDate: proj.dueDate || '',
      requireReview: proj.requireReview !== false
    };
  }
}, { immediate: true });

async function handleSaveBasicSettings() {
  if (!isLeader.value) return;

  if (form.value.startDate && form.value.dueDate && form.value.dueDate < form.value.startDate) {
    uiStore.showToast('⚠️ 預計結案日期不得早於起始日期！請檢查時程設定。', 'warning');
    return;
  }

  isSaving.value = true;
  try {
    await projectStore.updateProject({
      title: form.value.title.trim(),
      goal: form.value.goal.trim(),
      description: form.value.description.trim(),
      startDate: form.value.startDate,
      dueDate: form.value.dueDate,
      requireReview: form.value.requireReview
    });
  } catch (error) {
    uiStore.showToast(error instanceof Error ? error.message : '無法儲存專案設定。', 'danger');
  } finally {
    isSaving.value = false;
  }
}

async function copyInvite(format: 'code' | 'link') {
  const code = projectStore.activeProject?.inviteCode;
  if (!code) return;
  const label = format === 'link' ? '邀請連結' : '邀請碼';
  const url = new URL(router.resolve({ name: 'Projects' }).href, window.location.origin);
  url.hash = new URLSearchParams({ invite: code }).toString();
  try {
    await navigator.clipboard.writeText(format === 'link' ? url.href : code);
    uiStore.showToast(`已複製${label}。`, 'success');
  } catch {
    uiStore.showToast(`無法複製${label}，請確認瀏覽器允許剪貼簿存取。`, 'warning');
  }
}

async function resetInviteCode() {
  const projectId = projectStore.activeProject?.id;
  if (!projectId || !isLeader.value || isResettingInvite.value) return;
  if (!confirm('確定要重新生成邀請碼嗎？舊的邀請碼將立即失效。')) return;

  isResettingInvite.value = true;
  try {
    await projectStore.resetProjectInviteCode(projectId);
    uiStore.showToast('邀請碼已重新生成！', 'success');
  } catch (error) {
    uiStore.showToast(error instanceof Error ? error.message : '無法重新生成邀請碼。', 'danger');
  } finally {
    isResettingInvite.value = false;
  }
}

async function handleToggleArchive() {
  if (!isLeader.value || !projectStore.activeProject) return;
  if (isArchived.value) {
    await projectStore.unarchiveProject();
  } else {
    if (confirm(`確定要封存專案「${projectStore.activeProject.title}」嗎？封存後將歸檔於我的專題的已封存分區。`)) {
      await projectStore.archiveProject();
      router.push('/projects');
    }
  }
}

async function handleDeleteProject() {
  if (!projectStore.activeProject || !isLeader.value) return;
  const title = projectStore.activeProject.title;
  if (confirm(`【危險操作警告】確定要徹底刪除專案「${title}」嗎？所有資料將永久消除！`)) {
    await projectStore.deleteProject(projectStore.activeProject.id);
    router.push('/projects');
  }
}

async function handleLeaveProject() {
  const project = projectStore.activeProject;
  if (!project || isLeader.value || isLeaving.value) return;
  if (!confirm(`確定要退出專案「${project.title}」嗎？退出後，你主責的未完成任務會回到「待分派」。`)) return;

  isLeaving.value = true;
  try {
    await projectStore.leaveProject(project.id);
    uiStore.showToast(`已退出專案「${project.title}」。`, 'success');
    if (router.currentRoute.value.name === 'Settings') await router.replace({ name: 'Projects' });
  } catch (error) {
    uiStore.showToast(error instanceof Error ? error.message : '無法退出專案，請稍後再試。', 'danger');
  } finally {
    isLeaving.value = false;
  }
}
</script>

<style scoped>

.settings-content {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  max-width: 48rem;
  margin-inline: auto;
}

.settings-card {
  padding: 1.5rem;
}

.settings-section-title {
  font-size: 1.05rem;
  font-weight: 600;
  margin: 0 0 1rem 0;
  padding-bottom: 0.5rem;
  border-bottom: 1px solid var(--border-subtle);
}

.settings-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.settings-invite-input { font-family: var(--font-mono); background: var(--bg-subtle); }

.form-row {
  display: flex;
  gap: 0.85rem;
}

.checkbox-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.85rem;
  cursor: pointer;
}

.invite-code-box {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.85rem 1rem;
  background: var(--bg-subtle);
  border-radius: var(--radius-md);
  flex-wrap: wrap;
}

.code-text {
  font-size: 1.15rem;
  font-weight: 700;
  letter-spacing: 1px;
  color: var(--text-main);
  background: var(--bg-surface);
  padding: 0.25rem 0.65rem;
  border-radius: var(--radius-sm);
  border: 1px dashed var(--border-medium);
}

.danger-card {
  border-left: 4px solid var(--color-rose);
}
</style>
