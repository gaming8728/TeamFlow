<template>
  <div class="view-container projects-overview">
    <header class="overview-heading">
      <div>
        <h1>我的專題</h1>
        <p v-if="workspace.activeClass">{{ workspace.activeClass.schoolName }} · {{ workspace.activeClass.name }}</p>
        <p v-else>和同學一起完成分組報告、探究實作或課程專案。</p>
      </div>
      <div class="overview-actions">
        <RouterLink v-if="workspace.activeClass" :to="{ name: 'Schools' }" class="btn btn-secondary">
          <AppIcon name="school" /> 學校與班級
        </RouterLink>
        <button v-if="canWorkOnProjects" type="button" class="btn btn-secondary" @click="uiStore.openModal('modal-project-join')">
          <AppIcon name="vpn_key" /> 加入專題
        </button>
        <button v-if="canWorkOnProjects" type="button" class="btn btn-primary" @click="uiStore.openModal('modal-project-create')">
          <AppIcon name="add" /> 建立專題
        </button>
      </div>
    </header>

    <div v-if="projectStore.isLoading && !projectStore.workspaceProjects.length" class="card empty-state" role="status">
      正在載入專題…
    </div>
    <div v-else-if="!projectStore.workspaceProjects.length" class="card empty-state">
      <AppIcon name="create_new_folder" class="empty-state-icon" />
      <h2>{{ workspace.activeClass ? '目前沒有班級專題' : '你們的小組建好了嗎？' }}</h2>
      <p v-if="canWorkOnProjects">還沒建立的話，可以先用作業名稱開一個專題。已有同學建立，就拿邀請碼或連結加入同一個專題。</p>
      <p v-else>前往「學校與班級」查看負責班級的分工和進度。</p>
    </div>
    <template v-else>
      <section v-if="featuredProjects.length" class="overview-section overview-featured" aria-labelledby="featured-heading">
        <h2 id="featured-heading">最近更新的專題</h2>
        <div class="overview-featured-grid">
          <article v-for="project in featuredProjects" :key="project.id" class="card overview-featured-card">
            <div class="overview-featured-meta">
              <span class="badge badge-sage">{{ getProjectRole(project) }}</span>
              <span class="mono-metadata">
                <template v-if="project.completedTaskCount != null">{{ project.completedTaskCount }} / </template>{{ project.taskCount ?? project.tasks.length }} 任務
              </span>
            </div>
            <div class="overview-featured-title">
              <h3><button type="button" class="text-action overview-featured-link" @click="selectProject(project.id)">{{ project.title }}</button></h3>
              <ProjectInfoButton :project="project" class="overview-featured-info" />
            </div>
            <div class="overview-featured-footer">
              <ProjectProgress :value="getProjectProgress(project)" />
              <div class="overview-featured-meta">
                <ProjectMembers :members="project.members" />
                <span v-if="project.updatedAt || project.createdAt" class="mono-metadata">更新於 {{ formatDate(project.updatedAt || project.createdAt) }}</span>
              </div>
            </div>
          </article>
        </div>
      </section>

      <section class="overview-section overview-directory" aria-label="專題清單">
        <div class="overview-directory-toolbar">
          <div class="segmented-control" role="group" aria-label="專題狀態篩選">
            <button v-for="tab in tabs" :key="tab.status" type="button" :aria-pressed="currentTab === tab.status"
              @click="currentTab = tab.status">{{ tab.label }} <span>({{ projectGroups[tab.status].length }})</span></button>
          </div>
          <span class="overview-sort">依最近更新時間排序</span>
        </div>
        <h2 class="overview-mobile-directory-title">所有{{ tabs.find(tab => tab.status === currentTab)?.label }}專題</h2>
        <div v-if="!displayedProjects.length" class="card empty-state" role="status">
          {{ searchTerm ? '此狀態沒有符合搜尋條件的專題。' : `目前沒有${tabs.find(tab => tab.status === currentTab)?.label}的專題。` }}
        </div>
        <div v-else class="card overview-directory-card">
          <table class="overview-table" aria-label="專題名稱、成員與進度">
            <thead>
              <tr><th scope="col">專題名稱</th><th scope="col">我的角色</th><th scope="col">完成進度</th><th scope="col">任務數</th><th scope="col">最近更新</th></tr>
            </thead>
            <tbody>
              <tr v-for="project in displayedProjects" :key="project.id"
                :class="{ 'overview-mobile-featured': displayedProjects.length > 1 && project.id === featuredProjects[0]?.id }">
                <td>
                  <div class="overview-project-name">
                    <span class="shell-project-dot" aria-hidden="true"></span>
                    <div>
                      <button type="button" class="text-action" @click="selectProject(project.id)">{{ project.title }}</button>
                      <small class="overview-project-description" v-if="project.description || project.goal">{{ project.description || project.goal }}</small>
                      <small class="overview-project-count">
                        {{ project.taskCount ?? project.tasks.length }} 任務<template v-if="project.updatedAt"> · 更新於 {{ formatDate(project.updatedAt) }}</template>
                      </small>
                    </div>
                  </div>
                </td>
                <td><span :class="['badge', project.createdBy === authStore.currentUser?.id ? 'badge-sage' : 'badge-slate']">
                  {{ getProjectRole(project) }}
                </span></td>
                <td><ProjectProgress :value="getProjectProgress(project)" /></td>
                <td class="mono-metadata">{{ project.taskCount ?? project.tasks.length }}</td>
                <td class="mono-metadata overview-table-date">{{ formatDate(project.updatedAt || project.createdAt) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import AppIcon from '../components/common/AppIcon.vue';
import ProjectInfoButton from '../components/common/ProjectInfoButton.vue';
import ProjectMembers from '../components/common/ProjectMembers.vue';
import ProjectProgress from '../components/common/ProjectProgress.vue';
import { useAuthStore } from '../stores/auth';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import { useWorkspaceStore } from '../stores/workspace';
import type { Project } from '../types';

const router = useRouter();
const authStore = useAuthStore();
const projectStore = useProjectStore();
const uiStore = useUiStore();
const workspace = useWorkspaceStore();
const canWorkOnProjects = computed(() => !workspace.activeClass || workspace.activeClass.role === 'student');

const tabs = [
  { status: 'active', label: '進行中' },
  { status: 'completed', label: '已完成' },
  { status: 'archived', label: '已封存' }
] as const;
const currentTab = ref<(typeof tabs)[number]['status']>('active');
const searchTerm = computed(() => uiStore.projectSearch.trim().toLocaleLowerCase());
const filteredProjects = computed(() => projectStore.workspaceProjects
  .filter(project => project.title.toLocaleLowerCase().includes(searchTerm.value))
  .sort((left, right) => (right.updatedAt || right.createdAt || '').localeCompare(left.updatedAt || left.createdAt || '')));
const projectGroups = computed(() => ({
  active: filteredProjects.value.filter(project => !project.status || project.status === 'active'),
  completed: filteredProjects.value.filter(project => project.status === 'completed'),
  archived: filteredProjects.value.filter(project => project.status === 'archived')
}));
const displayedProjects = computed(() => projectGroups.value[currentTab.value]);
const featuredProjects = computed(() => currentTab.value === 'active' && !searchTerm.value ? projectGroups.value.active.slice(0, 2) : []);

function selectProject(id: string) {
  const project = projectStore.projects.find(item => item.id === id);
  if (workspace.activeClass?.role === 'teacher' && project?.classId) {
    void router.push({ name: 'Tasks', query: { class: project.classId, observe: id } });
    return;
  }
  projectStore.setActiveProject(id);
  void router.push({ name: 'Tasks' });
}

function getProjectRole(project: Project) {
  if (project.createdBy === authStore.currentUser?.id) return '專案組長';
  if (workspace.activeClass?.role === 'teacher' && project.classId) return '指導老師';
  return '協作成員';
}

function getProjectProgress(project: Project) {
  if (project.progress != null) return project.progress;
  if (!project.tasks.length) return 0;
  return Math.round(project.tasks.filter(task => task.status === 'done').length / project.tasks.length * 100);
}

const dateFormatter = new Intl.DateTimeFormat('zh-TW', { month: '2-digit', day: '2-digit', timeZone: 'Asia/Taipei' });
function formatDate(value?: string) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date);
}
</script>
