import { useRouter } from 'vue-router';
import { useProjectStore } from '../stores/project';

export function useOpenProjectWorkspace() {
  const router = useRouter();
  const projectStore = useProjectStore();

  return (projectId: string) => {
    const query = projectStore.observationQueryFor(projectId);
    if (!query) void projectStore.setActiveProject(projectId);
    return router.push({ name: 'Tasks', query });
  };
}
