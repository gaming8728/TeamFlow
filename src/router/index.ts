import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { useWorkspaceStore } from '../stores/workspace';
import { afterLoginLocation, rememberMoruLink } from './moru-link';

import ProjectsView from '../views/ProjectsView.vue';
import KanbanView from '../views/KanbanView.vue';
import TasksView from '../views/TasksView.vue';
import DashboardView from '../views/DashboardView.vue';
import MyTasksView from '../views/MyTasksView.vue';
import MembersView from '../views/MembersView.vue';
import SettingsView from '../views/SettingsView.vue';
import ProfileView from '../views/ProfileView.vue';
import AuthView from '../views/AuthView.vue';

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'Home',
    component: () => import('../views/HomeView.vue')
  },
  {
    path: '/projects',
    name: 'Projects',
    component: ProjectsView
  },
  {
    path: '/schools',
    name: 'Schools',
    component: () => import('../views/SchoolsView.vue')
  },
  {
    path: '/schools/classes/:classId/projects/:projectId',
    name: 'SchoolProject',
    redirect: to => ({ name: 'Tasks', query: { observe: String(to.params.projectId), class: String(to.params.classId) } })
  },
  {
    path: '/board',
    name: 'Kanban',
    component: KanbanView
  },
  {
    path: '/tasks',
    name: 'Tasks',
    component: TasksView
  },
  {
    path: '/dashboard',
    name: 'Dashboard',
    component: DashboardView
  },
  {
    path: '/my-tasks',
    name: 'MyTasks',
    component: MyTasksView
  },
  {
    path: '/members',
    name: 'Members',
    component: MembersView
  },
  {
    path: '/settings',
    name: 'Settings',
    component: SettingsView
  },
  {
    path: '/profile',
    name: 'Profile',
    component: ProfileView
  },
  {
    path: '/moru/connect',
    name: 'MoruConnect',
    component: () => import('../views/MoruConnectView.vue')
  },
  {
    path: '/login',
    name: 'Auth',
    component: AuthView
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/projects'
  }
];

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (to.name === 'Home' || from.name === 'Home' || to.name === 'SchoolProject' || from.name === 'SchoolProject') {
      return savedPosition ?? { top: 0 };
    }
  }
});

router.beforeEach(async (to) => {
  const authStore = useAuthStore();
  if (!authStore.currentUser && authStore.token) {
    await authStore.initAuth();
  }

  const hash = new URLSearchParams(to.fullPath.split('#', 2)[1]);
  const queryInvite = Array.isArray(to.query.invite) ? to.query.invite[0] : to.query.invite;
  const inviteCode = (hash.get('invite') ?? queryInvite ?? '').trim();
  if (hash.has('invite') || 'invite' in to.query) {
    if (inviteCode) useUiStore().setPendingProjectInvite(inviteCode);
    const { invite, ...query } = to.query;
    return {
      name: authStore.isLoggedIn ? 'Projects' : 'Auth',
      query: to.name === 'Auth' && !authStore.isLoggedIn ? query : {},
      replace: true
    };
  }

  // Public routes
  if (to.name === 'Home') {
    if (authStore.isLoggedIn) return { name: 'Projects' };
    if (to.hash === '#teamflow') return { name: 'Home', query: to.query, replace: true };
    return;
  }

  if (to.name === 'Auth') {
    if (authStore.isLoggedIn) return afterLoginLocation();
    return;
  }

  // Protected routes require login
  if (!authStore.isLoggedIn) {
    if (to.name === 'MoruConnect') rememberMoruLink(to.query);
    return { name: 'Auth' };
  }
  if (to.name !== 'MoruConnect' && authStore.currentUser) {
    await useWorkspaceStore().initialize(authStore.currentUser.id);
  }
});

export default router;
