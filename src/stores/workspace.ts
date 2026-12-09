import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { api } from '../api';
import type { SchoolMembership } from '../types';
import { readStoredValue, writeStoredValue } from '../utils/browser-storage';

const classNames = new Intl.Collator('zh-TW', { numeric: true });

export const useWorkspaceStore = defineStore('workspace', () => {
  const schools = ref<SchoolMembership[]>([]);
  const activeClassId = ref<string | null>(null);
  const classTeams = computed(() => schools.value.flatMap(school => school.classes
    .filter(classroom => school.role === 'student' || classroom.canObserve)
    .map(classroom => ({
      id: classroom.id, name: classroom.name, schoolId: school.id, schoolName: school.name, role: school.role
    }))).sort((a, b) => classNames.compare(a.name, b.name) || classNames.compare(a.schoolName, b.schoolName)));
  const activeClass = computed(() => classTeams.value.find(team => team.id === activeClassId.value));
  const error = ref('');
  const loading = ref(false);
  let accountId: string | null = null;
  let controller: AbortController | undefined;
  let pending: Promise<void> | undefined;
  const selectionKey = (id: string) => `teamflow_workspace_${id}`;
  const classKey = (id: string) => `teamflow_last_class_${id}`;

  function select(classId: string | null) {
    if (classId && !classTeams.value.some(team => team.id === classId)) return false;
    activeClassId.value = classId;
    if (accountId) {
      writeStoredValue(selectionKey(accountId), classId ? `class:${classId}` : 'personal', true);
      if (classId) writeStoredValue(classKey(accountId), classId);
    }
    return true;
  }

  function refresh() {
    if (pending) return pending;
    if (!accountId) return Promise.resolve();
    const id = accountId;
    controller = new AbortController();
    const signal = controller.signal;
    loading.value = true;
    error.value = '';
    pending = api.listSchools(signal).then(({ schools: available }) => {
      if (signal.aborted) return;
      schools.value = available;
      const session = readStoredValue(selectionKey(id), true);
      if (session === 'personal') {
        select(null);
        return;
      }
      const preferred = activeClassId.value ?? (session?.startsWith('class:') ? session.slice(6) : readStoredValue(classKey(id)));
      const team = classTeams.value.find(item => item.id === preferred) ?? classTeams.value[0];
      if (team) select(team.id);
      else activeClassId.value = null;
    }).catch(() => {
      if (!signal.aborted) error.value = '班級清單暫時無法載入，請重試。';
    }).finally(() => {
      if (signal.aborted) return;
      pending = undefined;
      controller = undefined;
      loading.value = false;
    });
    return pending;
  }

  function reset(clearSession = false) {
    if (clearSession && accountId) writeStoredValue(selectionKey(accountId), null, true);
    controller?.abort();
    controller = undefined;
    pending = undefined;
    accountId = null;
    schools.value = [];
    activeClassId.value = null;
    error.value = '';
    loading.value = false;
  }

  function initialize(userId: string) {
    if (accountId === userId) return pending ?? Promise.resolve();
    reset();
    accountId = userId;
    return refresh();
  }

  function startSession(userId: string) {
    reset(true);
    writeStoredValue(selectionKey(userId), null, true);
  }

  return { schools, classTeams, activeClass, activeClassId, loading, error, select, refresh, reset, initialize, startSession };
});
