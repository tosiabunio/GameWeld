import type { DonePage } from '@gameweld/domain';
import { useEffect, useRef, useState } from 'react';
import { api } from './api.ts';
import type { CardFilters } from './cardFilters.ts';
import { LANE_PAGE } from './lanePaging.ts';

/** Expanding the lane continues from its last cursor. A new search or a live update
 * invalidates that cursor and starts from the newest match. */
export function useDoneHistory(
  projectId: string,
  filters: CardFilters,
  version: number,
  revision: number,
) {
  const { text, assignee, type } = filters;
  const [limit, setLimit] = useState(LANE_PAGE);
  const [page, setPage] = useState<DonePage | null>(null);
  const [failed, setFailed] = useState(false);
  const cache = useRef<{ key: string; page: DonePage } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const key = JSON.stringify([projectId, text.trim(), assignee, type, version, revision]);
    const query = new URLSearchParams({ limit: String(LANE_PAGE) });
    if (text.trim()) query.set('text', text.trim());
    if (assignee) query.set('assignee', assignee);
    if (type) query.set('type', type);
    async function read() {
      let result = cache.current?.key === key ? cache.current.page : null;
      const items = result?.items.slice() ?? [];
      while (!result || (result.next && items.length < limit)) {
        if (result?.next) {
          query.set('beforeId', result.next.beforeId);
          query.set('beforeAt', result.next.beforeAt);
        }
        result = await api.donePage(projectId, query, controller.signal);
        if (controller.signal.aborted) return;
        items.push(...result.items);
      }
      const updated = { ...result, items };
      cache.current = { key, page: updated };
      setPage(updated);
      setFailed(false);
    }
    const timer = window.setTimeout(
      () =>
        void read().catch(() => {
          if (!controller.signal.aborted) setFailed(true);
        }),
      text.trim() ? 150 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, text, assignee, type, limit, version, revision]);
  return { page, failed, setLimit };
}
