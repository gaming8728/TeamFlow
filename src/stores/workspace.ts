import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { api } from '../api';
import type { SchoolMembership } from '../types';
import { readStoredValue, writeStoredValue } from '../utils/browser-storage';

export const useWorkspaceStore = defineStore('workspace', () => {
  const schools = ref<SchoolMembership[]>([]);
  const activeSchoolId = ref<string | null>(null);
  const activeSchool = computed(() => schools.value.find(school => school.id === activeSchoolId.value));
  const error = ref('');
  const loading = ref(false);
  let accountId: string | null = null;
  let controller: AbortController | undefined;
  let pending: Promise<void> | undefined;
  const selectionKey = (id: string) => `teamflow_workspace_${id}`;
  const schoolKey = (id: string) => `teamflow_last_school_${id}`;

  function select(schoolId: string | null) {
    if (schoolId && !schools.value.some(school => school.id === schoolId)) return false;
    activeSchoolId.value = schoolId;
    if (accountId) {
      writeStoredValue(selectionKey(accountId), schoolId ? `school:${schoolId}` : 'personal', true);
      if (schoolId) writeStoredValue(schoolKey(accountId), schoolId);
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
      const preferred = activeSchoolId.value ?? (session?.startsWith('school:') ? session.slice(7) : readStoredValue(schoolKey(id)));
      const school = available.find(item => item.id === preferred) ?? available[0];
      if (school) select(school.id);
      else activeSchoolId.value = null;
    }).catch(() => {
      if (!signal.aborted) error.value = '學校清單暫時無法載入，請重試。';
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
    activeSchoolId.value = null;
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

  return { schools, activeSchool, activeSchoolId, loading, error, select, refresh, reset, initialize, startSession };
});
