import { CardIcon } from '../components/CardIcon.tsx';
import { useLatestRequest } from '../useLatestRequest.ts';
import type { BacklogItem, BacklogLane } from '@gameweld/domain';
import { BACKLOG_LANES, LANE_LABELS, laneOf } from '@gameweld/domain';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useParams } from 'react-router';
import { api } from '../api.ts';
import { LoadError } from '../components/LoadError.tsx';
import { t } from '../i18n/index.ts';
import { ItemBreakdown } from './ItemBreakdown.tsx';
import { useProject } from './ProjectPage.tsx';

/**
 * Breakdown tab (specification Section 13): pick a backlog item on the left, inspect its
 * description and its Code, Assets, and Content task columns on the right.
 */
export function BreakdownPage() {
  const { project, dataVersion } = useProject();
  const { itemId } = useParams<{ itemId?: string }>();
  const [items, setItems] = useState<BacklogItem[] | null>(null);

  const [loadFailed, setLoadFailed] = useState(false);
  const startRequest = useLatestRequest();
  const reload = useCallback(async () => {
    const current = startRequest();
    try {
      const result = await api.backlog(project.id);
      if (!current()) return;
      setItems(result);
      setLoadFailed(false);
    } catch {
      if (!current()) return;
      // The list that is shown stays. With none shown yet, there is another try to offer.
      setLoadFailed(true);
    }
  }, [project.id, startRequest]);

  // Also when someone else changes the project (live updates).
  useEffect(() => {
    void reload();
  }, [reload, dataVersion]);

  // The list scrolls on its own, so an item opened from elsewhere may sit out of sight in it.
  const nav = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setExpanded(false), [itemId]);
  useEffect(() => {
    const list = nav.current;
    const active = list?.querySelector<HTMLElement>('a.active');
    if (!list || !active) return;
    const [outer, inner] = [list.getBoundingClientRect(), active.getBoundingClientRect()];
    if (inner.top < outer.top || inner.bottom > outer.bottom)
      list.scrollTop += inner.top - outer.top - (outer.height - inner.height) / 2;
  }, [itemId, items, expanded]);

  const grouped = useMemo(() => {
    const map = new Map<BacklogLane, BacklogItem[]>(BACKLOG_LANES.map((l) => [l, []]));
    for (const item of items ?? []) map.get(laneOf(item))!.push(item);
    return map;
  }, [items]);

  return (
    <div className="breakdown-layout">
      {itemId && (
        <button
          type="button"
          className="item-nav-toggle"
          ref={toggle}
          aria-expanded={expanded}
          aria-controls="breakdown-items"
          onClick={() => setExpanded((open) => !open)}
        >
          <CardIcon name="list" size={16} />
          {t('Backlog items')}
          {items && <span className="count">{items.length}</span>}
          <CardIcon name="down" size={16} />
        </button>
      )}
      <nav
        id="breakdown-items"
        className="item-nav"
        aria-label={t('Backlog items')}
        data-testid="item-nav"
        ref={nav}
      >
        {items === null ? (
          loadFailed ? (
            <LoadError
              small
              message={t('Could not load the Backlog')}
              retry={() => void reload()}
            />
          ) : (
            <p className="muted small">{t('Loading…')}</p>
          )
        ) : items.length === 0 ? (
          <p className="muted small">{t('No backlog items yet. Add some on the Backlog tab.')}</p>
        ) : (
          BACKLOG_LANES.map((lane) => {
            const laneItems = grouped.get(lane)!;
            if (laneItems.length === 0) return null;
            return (
              <section key={lane} className={`group-${lane}`}>
                <h4>
                  {t(LANE_LABELS[lane])} <span className="count">{laneItems.length}</span>
                </h4>
                <ul>
                  {laneItems.map((item) => (
                    <li key={item.id}>
                      <NavLink
                        to={`/projects/${project.id}/breakdown/${item.id}`}
                        onClick={(event) => {
                          if (
                            expanded &&
                            !event.metaKey &&
                            !event.ctrlKey &&
                            !event.shiftKey &&
                            !event.altKey
                          ) {
                            setExpanded(false);
                            toggle.current?.focus({ preventScroll: true });
                          }
                        }}
                        className={({ isActive }) => (isActive ? 'active' : '')}
                      >
                        <span className="item-nav-title">{item.title}</span>
                        <span className="muted small">
                          {item.taskCounts.completed}/{item.taskCounts.total}
                        </span>
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </nav>
      <div className="breakdown-main">
        {itemId ? (
          <ItemBreakdown
            key={itemId}
            itemId={itemId}
            backlog={items ?? (loadFailed ? 'error' : 'loading')}
            onChanged={reload}
          />
        ) : (
          <p className="muted">{t('Choose a backlog item to see its breakdown.')}</p>
        )}
      </div>
    </div>
  );
}
