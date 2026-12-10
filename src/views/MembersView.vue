<template>
  <div class="view-container">

    <div v-if="projectStore.activeProject" class="members-view-content">
      <div class="card member-directory">
        <table aria-label="團隊成員與負責的任務">
          <thead>
            <tr><th scope="col">團隊成員</th><th scope="col">專案角色</th><th scope="col">負責任務</th><th scope="col">負責任務的進度</th></tr>
          </thead>
          <tbody>
            <tr v-for="member in sortedMembers" :key="member.id">
              <th scope="row">{{ member.name }}</th>
              <td><span :class="['badge', member.id === projectStore.activeProject.createdBy ? 'badge-sage' : 'badge-slate']">
                {{ member.id === projectStore.activeProject.createdBy ? '專案組長' : '協作成員' }}
              </span></td>
              <td class="mono-metadata">{{ workload.get(member.id)?.total ?? 0 }}</td>
              <td class="mono-metadata">{{ workload.get(member.id)?.progress ?? 0 }}%</td>
            </tr>
          </tbody>
        </table>
      </div>
      <details class="member-details">
        <summary>組員專長與可投入時間</summary>
        <!-- Members Grid -->
        <div class="section-title-row">
          <h3><AppIcon name="group" /> 團隊成員</h3>
          <span class="badge badge-slate">{{ projectStore.activeProject.members.length }} 位成員</span>
        </div>

        <div class="members-grid">
          <div
            v-for="member in sortedMembers"
            :key="member.id"
            class="member-card card"
          >
            <div class="member-card-header">
              <UserAvatar
                :name="member.name"
                :avatar-url="member.avatar"
                :avatar-color="member.avatarColor || '#6B8F77'"
                size="md"
              />

              <div class="member-header-info">
                <div style="display: flex; align-items: center; gap: 0.4rem; white-space: nowrap; overflow: hidden;">
                  <h4 class="member-name">{{ member.name }}</h4>
                  <span
                    v-if="member.id === projectStore.activeProject.createdBy"
                    class="badge badge-apricot"
                    style="font-size: 0.65rem; white-space: nowrap;"
                  >
                     專案組長
                  </span>
                  <span v-else class="badge badge-slate" style="font-size: 0.65rem; white-space: nowrap;">
                    組員
                  </span>
                </div>
                <div class="member-role" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                  {{ member.role || '專案組員' }}
                </div>
              </div>

              <!-- Edit button: 僅本人可編輯自己的組員檔案（即使為組長亦不可編輯他人） -->
              <button
                v-if="!projectStore.observation && member.id === authStore.currentUser?.id"
                type="button"
                class="btn btn-subtle btn-sm btn-edit-own"
                @click="uiStore.openModal('modal-member-form', { member, isGlobal: false })"
              >
                <AppIcon name="edit" /> 編輯我的組員資料
              </button>

              <button
                type="button"
                class="btn btn-icon member-info-button"
                :aria-label="`${member.name}的成員資訊`"
                :aria-expanded="expandedMemberId === member.id"
                :aria-controls="`member-info-${member.id}`"
                :title="expandedMemberId === member.id ? '收合成員資訊' : '查看成員資訊'"
                @click="toggleMemberDetails(member.id)"
              >
                <AppIcon :name="expandedMemberId === member.id ? 'keyboard_arrow_up' : 'badge'" />
              </button>
            </div>

            <div v-if="expandedMemberId === member.id" :id="`member-info-${member.id}`" class="member-card-body">
              <div class="member-meta-item">
                <span class="meta-label">每週可投入時間</span>
                <span class="meta-val">{{ member.weeklyCapacityHours || 15 }} hr / 週</span>
              </div>

              <div class="member-meta-item" v-if="member.skills && member.skills.length > 0">
                <span class="meta-label">擅長的事</span>
                <div class="skills-tags">
                  <span v-for="(skill, idx) in member.skills" :key="idx" class="badge badge-slate skill-pill">
                    <span>{{ parseSkill(skill).name }}</span>
                    <span v-if="parseSkill(skill).level" class="skill-star-rating" style="margin-left: 0.25rem; font-size: 0.7rem; color: #E6A23C;">
                      {{ parseSkill(skill).level }} / 5
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </details>
    </div>
  </div>
</template>

<script setup lang="ts">
import AppIcon from '../components/common/AppIcon.vue';
import { computed, ref } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import UserAvatar from '../components/common/UserAvatar.vue';

const authStore = useAuthStore();
const projectStore = useProjectStore();
const uiStore = useUiStore();
const expandedMemberId = ref<string | null>(null);

function toggleMemberDetails(memberId: string) {
  expandedMemberId.value = expandedMemberId.value === memberId ? null : memberId;
}

const workload = computed(() => {
  const counts = new Map<string, { total: number; done: number; progress: number }>();
  for (const task of projectStore.activeProject?.tasks ?? []) {
    if (!task.assigneeId) continue;
    const stats = counts.get(task.assigneeId) ?? { total: 0, done: 0, progress: 0 };
    stats.total += 1;
    stats.done += Number(task.status === 'done');
    counts.set(task.assigneeId, stats);
  }
  for (const stats of counts.values()) stats.progress = Math.round(stats.done / stats.total * 100);
  return counts;
});

const sortedMembers = computed(() => {
  const members = projectStore.activeProject?.members || [];
  if (members.length <= 1) return members;

  const leaderId = projectStore.activeProject?.createdBy;
  const currentUserId = authStore.currentUser?.id;

  return [...members].sort((a, b) => {
    // 1. 組長排在第一個
    const aIsLeader = a.id === leaderId;
    const bIsLeader = b.id === leaderId;
    if (aIsLeader && !bIsLeader) return -1;
    if (!aIsLeader && bIsLeader) return 1;

    // 2. 接下來是自己
    const aIsSelf = a.id === currentUserId;
    const bIsSelf = b.id === currentUserId;
    if (aIsSelf && !bIsSelf) return -1;
    if (!aIsSelf && bIsSelf) return 1;

    // 3. 其餘人依名字字母/筆畫排序
    return (a.name || '').localeCompare(b.name || '', 'zh-Hant');
  });
});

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
</script>

<style scoped>

.section-title-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
}

.section-title-row h3 {
  font-size: 1.15rem;
  font-weight: 600;
  margin: 0;
}

.members-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 1.25rem;
}

.member-card {
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
}

.member-card-header {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 0;
}

.member-header-info {
  flex: 1;
  min-width: 0;
}

.member-name {
  font-size: 1rem;
  font-weight: 600;
  color: var(--text-main);
  margin: 0;
  white-space: nowrap !important;
  overflow: hidden;
  text-overflow: ellipsis;
}

.member-role {
  font-size: 0.8rem;
  color: var(--text-muted);
  margin-top: 0.15rem;
}

.btn-edit-own {
  font-size: 0.75rem;
  padding: 0.25rem 0.6rem;
  white-space: nowrap;
}

.member-info-button { margin-inline-start: auto; }

.member-card-body {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  margin-block-start: 1rem;
  padding-block-start: 1rem;
  border-block-start: 1px solid var(--border-subtle);
}

.member-meta-item {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.meta-label {
  font-size: 0.725rem;
  color: var(--text-muted);
}

.meta-val {
  font-size: 0.85rem;
  font-weight: 500;
}

.skills-tags {
  display: flex;
  gap: 0.35rem;
  flex-wrap: wrap;
}

.skill-pill {
  font-size: 0.725rem;
  padding: 0.15rem 0.45rem;
}
</style>
