<template>
  <div class="view-container">

    <!-- Skeleton Loading 骨架屏：切換專案或載入中時顯示，避免閃爍舊專案畫面 -->
    <div v-if="projectStore.isLoading || !projectStore.activeProject" class="dashboard-skeleton">
      <div class="stat-cards-row">
        <div v-for="i in 4" :key="i" class="stat-card card skeleton-card">
          <div class="skeleton-icon"></div>
          <div class="skeleton-text-group">
            <div class="skeleton-line skeleton-title"></div>
            <div class="skeleton-line skeleton-sub"></div>
          </div>
        </div>
      </div>
      <div class="dashboard-grid">
        <div class="card dashboard-panel skeleton-panel">
          <div class="skeleton-line skeleton-header"></div>
          <div v-for="j in 3" :key="j" class="skeleton-line skeleton-row"></div>
        </div>
        <div class="card dashboard-panel skeleton-panel">
          <div class="skeleton-line skeleton-header"></div>
          <div v-for="k in 2" :key="k" class="skeleton-line skeleton-row"></div>
        </div>
      </div>
    </div>

    <div v-else class="dashboard-content">
      <!-- 4 Stat Cards -->
      <div class="stat-cards-row">
        <div v-for="metric in metrics" :key="metric.label" class="stat-card dashboard-metric card">
          <div class="stat-label">
            <RouterLink v-if="metric.label === '待審核成果'" :to="{ name: 'Tasks', query: { ...$route.query, status: 'review' } }" class="text-action">{{ metric.label }}</RouterLink>
            <template v-else>{{ metric.label }}</template>
          </div>
          <div class="stat-num" :class="metric.tone">{{ metric.value }}</div>
          <div class="stat-caption">{{ metric.caption }}</div>
        </div>
      </div>

      <div class="dashboard-grid">
        <!-- Blocker & Support Area -->
        <div class="card dashboard-panel">
          <div class="panel-header">
            <h3><AppIcon name="chat_bubble_outline" /> 需要協助的任務</h3>
            <span :class="['badge', blockedTasks.length > 0 ? 'badge-rose' : 'badge-sage']">
              {{ blockedTasks.length }} 待協助
            </span>
          </div>

          <div v-if="blockedTasks.length === 0" class="empty-blockers">
            目前沒有求助中的任務。遇到困難時，可以到任務看板回報需要的協助。
          </div>

          <div v-else class="blockers-list">
            <button
              v-for="task in blockedTasks"
              :key="task.id"
              type="button"
              class="blocker-item card"
              @click="uiStore.openModal('modal-task-detail', task)"
            >
              <span class="blocker-item-title">
                <strong>{{ task.title }}</strong>
              </span>
              <span v-if="task.blocker?.reason">
                <strong>卡關原因：</strong>{{ task.blocker.reason }}
              </span>
              <span v-if="task.blocker?.needHelpWith">
                <strong>需要協助：</strong>{{ task.blocker?.needHelpWith }}
              </span>
            </button>
          </div>
        </div>

        <!-- Workload Distribution -->
        <div class="card dashboard-panel">
          <div class="panel-header">
            <h3><AppIcon name="group" /> 團隊工作量</h3>
          </div>

          <p class="dashboard-workload-note">本週負載比較週一至週日內到期、尚未完成或提交審核的主責任務預估工時，以及每週可投入時間。</p>
          <div class="member-load-list">
            <div
              v-for="member in projectStore.activeProject.members"
              :key="member.id"
              class="member-load-item"
            >
              <div class="member-load-top">
                <div style="display: flex; align-items: center; gap: 0.5rem;">
                  <div
                    class="avatar avatar-sm"
                    :style="{ backgroundColor: member.avatarColor || '#6B8F77', color: 'white' }"
                  >
                    {{ member.name.charAt(0) }}
                  </div>
                  <strong>{{ member.name }}</strong>
                  <span v-if="member.id === projectStore.activeProject.createdBy" class="badge badge-apricot" style="font-size: 0.65rem;">
                     組長
                  </span>
                </div>

                <div class="load-hours-text">
                  <strong>{{ getWeeklyHours(member.id) }}</strong> / {{ Math.max(1, member.weeklyCapacityHours || 15) }} hr
                  <span style="color: var(--text-muted); font-size: 0.75rem;">
                    ({{ getMemberLoadPercent(member.id, member.weeklyCapacityHours || 15) }}%)
                  </span>
                </div>
              </div>

              <!-- Progress bar -->
              <p class="dashboard-workload-note">專題累計 {{ getMemberHours(member.id) }} 小時</p>
              <div class="load-bar">
                <div
                  :class="['load-fill', getLoadBarClass(member.id, member.weeklyCapacityHours || 15)]"
                  :style="{ width: `${Math.min(100, getMemberLoadPercent(member.id, member.weeklyCapacityHours || 15))}%` }"
                ></div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <ProjectRoadmap :key="projectStore.activeProject.id" :project="projectStore.activeProject" />
    </div>
  </div>
</template>

<script setup lang="ts">
import AppIcon from '../components/common/AppIcon.vue';
import { computed } from 'vue';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import ProjectRoadmap from '../components/dashboard/ProjectRoadmap.vue';

const projectStore = useProjectStore();
const uiStore = useUiStore();

const allTasks = computed(() => projectStore.activeProject?.tasks || []);
const inProgressTasks = computed(() => allTasks.value.filter(t => t.status === 'inprogress'));
const doneTasks = computed(() => allTasks.value.filter(t => t.status === 'done'));
const blockedTasks = computed(() => allTasks.value.filter(t => t.status === 'blocked'));
const reviewTasks = computed(() => allTasks.value.filter(task => task.status === 'review'));
const activeContributors = computed(() => new Set(inProgressTasks.value
  .flatMap(task => [task.assigneeId, task.collaboratorId]).filter(Boolean)).size);
const metrics = computed(() => [
  { label: '總任務數', value: allTasks.value.length, caption: `${projectStore.activeProject?.phases.length ?? 0} 個階段分區`, tone: '' },
  { label: '進行中任務', value: inProgressTasks.value.length, caption: `${activeContributors.value} 位成員協作中`, tone: 'metric-teal' },
  { label: '待審核成果', value: reviewTasks.value.length, caption: `${blockedTasks.value.length} 項任務需要協助`, tone: 'metric-warning' },
  { label: '整體完成率', value: `${Math.round(doneTasks.value.length / Math.max(1, allTasks.value.length) * 100)}%`, caption: `已完成 ${doneTasks.value.length} 項任務`, tone: '' }
]);

function getMemberHours(memberId: string): number {
  return Math.max(0, allTasks.value
    .filter(t => t.assigneeId === memberId)
    .reduce((sum, t) => sum + Math.max(0, t.actualHours || t.estimatedHours || 0), 0));
}

const week = computed(() => {
  const day = new Date();
  day.setDate(day.getDate() - (day.getDay() + 6) % 7);
  const start = day.toLocaleDateString('sv-SE');
  day.setDate(day.getDate() + 7);
  return { start, end: day.toLocaleDateString('sv-SE') };
});

function getWeeklyHours(memberId: string): number {
  return allTasks.value.filter(task => task.assigneeId === memberId &&
    task.status !== 'done' && task.status !== 'review' && task.dueDate &&
    task.dueDate >= week.value.start && task.dueDate < week.value.end)
    .reduce((sum, task) => sum + Math.max(0, task.estimatedHours || 0), 0);
}

function getMemberLoadPercent(memberId: string, capacity: number): number {
  const validCap = Math.max(1, capacity || 15);
  return Math.round(getWeeklyHours(memberId) / validCap * 100);
}

function getLoadBarClass(memberId: string, capacity: number): string {
  const hours = getWeeklyHours(memberId);
  const validCap = Math.max(1, capacity || 15);
  const ratio = hours / validCap;
  if (ratio > 1) return 'load-overload';
  if (ratio > 0.8) return 'load-warning';
  return 'load-normal';
}
</script>

<style scoped>

.stat-cards-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 1rem;
  margin-bottom: 1.5rem;
}

.stat-card {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 1.25rem;
}
.dashboard-metric { display: grid; gap: 6px; align-content: start; }
.dashboard-metric .stat-num { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
.dashboard-metric .metric-teal { color: var(--teal); }
.dashboard-metric .metric-warning { color: var(--color-warning); }
.stat-caption { color: var(--text-muted); font-size: 0.75rem; }

.stat-icon {
  width: 48px;
  height: 48px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.35rem;
}

.stat-num {
  font-size: 1.65rem;
  font-weight: 700;
  color: var(--text-main);
  line-height: 1.1;
}

.stat-label {
  font-size: 0.775rem;
  color: var(--text-muted);
  margin-top: 0.2rem;
}

@media (max-width: 600px) {
  .stat-cards-row { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .stat-card { padding: 12px; gap: 8px; min-width: 0; }
  .stat-icon { width: 30px; height: 30px; flex: none; }
  .stat-num { font-size: 1.375rem; }
}

.dashboard-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
  gap: 1.25rem;
  margin-bottom: 1.5rem;
}

.dashboard-panel {
  min-width: 0;
  padding: 1.25rem;
}

.panel-header {
  flex-wrap: wrap;
  gap: 8px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
  padding-bottom: 0.5rem;
  border-bottom: 1px solid var(--border-subtle);
}

.panel-header h3 {
  font-size: 1rem;
  font-weight: 600;
  margin: 0;
}

.member-load-list {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.member-load-item {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.member-load-top {
  flex-wrap: wrap;
  gap: 8px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.85rem;
}

.load-bar {
  height: 8px;
  background: var(--bg-subtle);
  border-radius: var(--radius-full);
  overflow: hidden;
}

.load-fill {
  height: 100%;
  border-radius: var(--radius-full);
  transition: width 0.3s ease;
}

.load-normal { background: var(--color-sage-dark); }
.load-warning { background: var(--color-apricot-dark); }
.load-overload { background: var(--color-rose-dark); }

.empty-blockers {
  padding: 2.5rem 1rem;
  text-align: center;
  color: var(--text-muted);
  font-size: 0.85rem;
}

.blockers-list {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

/* Skeleton Loading 樣式 */
.skeleton-card {
  min-height: 80px;
  background: var(--bg-surface);
  position: relative;
  overflow: hidden;
}

.skeleton-icon {
  width: 48px;
  height: 48px;
  border-radius: var(--radius-md);
  background: var(--bg-subtle);
  animation: skeletonPulse 1.5s ease-in-out infinite;
}

.skeleton-text-group {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.skeleton-line {
  background: var(--bg-subtle);
  border-radius: 4px;
  animation: skeletonPulse 1.5s ease-in-out infinite;
}

.skeleton-title {
  width: 50%;
  height: 1.4rem;
}

.skeleton-sub {
  width: 70%;
  height: 0.8rem;
}

.skeleton-panel {
  min-height: 200px;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.skeleton-header {
  width: 40%;
  height: 1.25rem;
}

.skeleton-row {
  width: 100%;
  height: 2.2rem;
}

@keyframes skeletonPulse {
  0% { opacity: 0.5; }
  50% { opacity: 0.9; }
  100% { opacity: 0.5; }
}
</style>
