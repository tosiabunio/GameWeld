import type { Task } from '@gameweld/domain';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api.ts';
import { useLatestRequest } from './useLatestRequest.ts';
import { useProject } from './pages/ProjectPage.tsx';

/** The cards and the archive confirmation must describe the same set of tasks. */
export function useBreakdownTasks(projectId: string, itemId: string) {
  const { dataVersion } = useProject();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const startRequest = useLatestRequest();
  const reload = useCallback(async () => {
    const current = startRequest();
    setLoading(true);
    try {
      const result = await api.tasks(projectId, itemId);
      if (!current()) return;
      setTasks(result);
      setLoadFailed(false);
    } catch {
      if (current()) setLoadFailed(true);
    } finally {
      if (current()) setLoading(false);
    }
  }, [projectId, itemId, startRequest]);

  useEffect(() => {
    void reload();
  }, [reload, dataVersion]);
  return { tasks, reload, loadFailed, loading };
}
