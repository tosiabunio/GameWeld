import type { BacklogItem, BacklogLane, ScopeSummary, MoscowCategory } from '@gameweld/domain';
import {
  BACKLOG_LANES,
  CATEGORY_LABELS,
  LANE_LABELS,
  laneOf,
  MOSCOW_CATEGORIES,
} from '@gameweld/domain';
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type SubmitEvent,
} from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api.ts';
import { backlogFiltersOn, matchesItem, useCardFilters } from '../cardFilters.ts';
import { ActionMenu } from '../components/ActionMenu.tsx';
import { CardFilterControls, CardFilterRow } from '../components/CardFilterBar.tsx';
import { CardLanes, type Lane } from '../components/CardLanes.tsx';
import { coverImages, NOT_A_COVER_IMAGE } from '../components/coverDrop.ts';
import { DisplayMenu } from '../components/DisplayMenu.tsx';
import { useDisplayOptions } from '../displayOptions.ts';
import { acceptedMonth, acceptedMonthKey, recentCount } from '../doneWindow.ts';
import { LoadError } from '../components/LoadError.tsx';
import { LocaleContext, t, tj, tp } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { LANE_PAGE } from '../lanePaging.ts';
import { useDoneHistory } from '../useDoneHistory.ts';
import { useProject } from './ProjectPage.tsx';

const isCategory = (lane: string): lane is MoscowCategory =>
  (MOSCOW_CATEGORIES as readonly string[]).includes(lane);

export function BacklogPage() {
  const { lang } = useContext(LocaleContext);
  const { project, backlogVersion } = useProject();
  const [filters] = useCardFilters(project.id);
  const [revision, setRevision] = useState(0);
  const {
    page: done,
    failed: doneFailed,
    setLimit,
  } = useDoneHistory(project.id, filters, backlogVersion, revision);
  const navigate = useNavigate();
  const canManage = project.permissions['backlog.manage'];
  const [items, setItems] = useState<BacklogItem[] | null>(null);
  const [error, setError] = useErrorMessage();

  const canSelectScope = project.permissions['board.select_scope'];
  const [board, setBoard] = useState<ScopeSummary | null>(null);
  const [activating, setActivating] = useState<string | null>(null);
  // A dropped picture becomes the item's cover, which only backlog editors may change.
  const canSetCover = project.permissions['backlog.manage'];
  const [uploading, setUploading] = useState<string | null>(null);

  const [loadFailed, setLoadFailed] = useState(false);
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const [nextItems, nextBoard] = await Promise.all([
        api.unfinishedBacklog(project.id),
        canSelectScope ? api.scopeSummary(project.id) : null,
      ]);
      if (request !== latest.current) return;
      setItems(nextItems);
      setBoard(nextBoard);
      setLoadFailed(false);
    } catch {
      // What is shown stays. With nothing shown yet, the page says so and offers another try.
      if (request === latest.current) setLoadFailed(true);
    }
  }, [project.id, canSelectScope]);

  // Also when someone else changes the project (live updates).
  useEffect(() => {
    void reload();
  }, [reload, backlogVersion]);

  const grouped = useMemo(() => {
    const map = new Map<BacklogLane, BacklogItem[]>(BACKLOG_LANES.map((l) => [l, []]));
    for (const item of items ?? []) map.get(laneOf(item))!.push(item);
    map.get('ready_for_review')!.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    // By acceptance: a comment on an item accepted long ago must not lift it to the top.
    map.set('done', done?.items ?? []);
    return map;
  }, [items, done]);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError('Something went wrong', e);
    }
    setRevision((v) => v + 1);
    await reload();
  }

  /** Dropped images become attachments; the server makes the last one the cover. */
  async function attachImages(item: BacklogItem, files: File[]) {
    const images = coverImages(files);
    if (images.length === 0) {
      setError(NOT_A_COVER_IMAGE);
      return;
    }
    setUploading(item.id);
    await run(async () => {
      for (const file of images) await api.uploadAttachment(project.id, { itemId: item.id }, file);
    });
    setUploading(null);
  }

  const move = (
    item: BacklogItem,
    category: MoscowCategory,
    afterId: string | null,
    beforeId: string | null,
  ) => run(() => api.moveItem(project.id, item.id, { category, afterId, beforeId }));

  /** Non-drag alternative: shift a card one slot within its lane. */
  function moveBy(item: BacklogItem, delta: -1 | 1) {
    const lane = grouped.get(item.category)!;
    const idx = lane.findIndex((i) => i.id === item.id);
    const target = idx + delta;
    if (target < 0 || target >= lane.length) return;
    const without = lane.filter((i) => i.id !== item.id);
    void move(item, item.category, without[target - 1]?.id ?? null, without[target]?.id ?? null);
  }

  const filtering = backlogFiltersOn(filters);
  const { doneWindow } = useDisplayOptions();

  const lanes: Lane<BacklogItem>[] = useMemo(
    () =>
      BACKLOG_LANES.map((lane) => ({
        id: lane,
        title: t(LANE_LABELS[lane]),
        items:
          filtering && lane !== 'done'
            ? grouped.get(lane)!.filter((item) => matchesItem(item, filters))
            : grouped.get(lane)!,
        total: grouped.get(lane)!.length,
        droppable: isCategory(lane),
        className: isCategory(lane) ? `prio-${lane}` : `lifecycle state-${lane}`,
        // Done only grows: it shows what was accepted lately, and the rest by month behind
        // "Show older". A filter looks through all of it.
        ...(lane === 'done'
          ? {
              older: true,
              total: done?.total ?? 0,
              matched: done?.matched ?? 0,
              onLimitChange: setLimit,
              groupOf: acceptedMonthKey,
              groupTitle: (item: BacklogItem) => acceptedMonth(item, lang),
              ...(filtering
                ? {}
                : { limit: recentCount(grouped.get('done')!, doneWindow, new Date(), LANE_PAGE) }),
            }
          : {}),
        ...(isCategory(lane) && canManage
          ? {
              footer: (
                <AddItemForm
                  category={lane}
                  onAdd={(title) =>
                    run(() => api.createItem(project.id, { title, category: lane }))
                  }
                />
              ),
            }
          : {}),
      })),
    [grouped, canManage, project.id, filtering, filters, doneWindow, done, setLimit, lang],
  );

  const retry = (
    <LoadError
      message={t('Could not load the Backlog')}
      retry={() => {
        setRevision((v) => v + 1);
        void reload();
      }}
    />
  );
  const failed = loadFailed || doneFailed;
  if (!items || !done) return failed ? retry : <p>{t('Loading…')}</p>;
  const totalItems = items.length + done.total;
  return (
    <div data-testid="backlog">
      {/* One line, so that the lanes get the height: the title, its figures, and the controls. */}
      <header className="section-head">
        <div className="section-head-title">
          <h1>{t('Backlog')}</h1>
          <p className="muted small">
            {/* English says "items" whatever the count; other languages take the form they need. */}
            {t('{items} · {count} on the Workboard', {
              items: `${totalItems} ${tp(totalItems, 'items', 'items')}`,
              count: items.filter((item) => item.activeBoard).length,
            })}
          </p>
        </div>
        <div className="row page-controls">
          <CardFilterControls projectId={project.id} people={project.members} />
          <DisplayMenu done />
        </div>
      </header>
      {failed && retry}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <CardFilterRow
        projectId={project.id}
        board={false}
        shown={lanes.reduce((sum, lane) => sum + (lane.matched ?? lane.items.length), 0)}
        total={totalItems}
        noun="items"
      />
      <CardLanes
        lanes={lanes}
        reorder={!filtering}
        collapseKey={`backlog:${project.id}`}
        canDrag={canManage}
        isDraggable={(item) => item.state === 'open'}
        onFilesDrop={canSetCover ? (item, files) => void attachImages(item, files) : undefined}
        // A click anywhere on a card opens the item, as a click on a task's card opens the task.
        onCardClick={(item) => void navigate(`/projects/${project.id}/breakdown/${item.id}`)}
        onMove={(item, laneId, afterId, beforeId) =>
          move(item, laneId as MoscowCategory, afterId, beforeId)
        }
        renderCard={(item, { index, count }) => (
          <>
            {item.coverAttachmentId && (
              <img
                className="cover"
                src={api.coverUrl(project.id, item.coverAttachmentId)}
                alt=""
                loading="lazy"
                decoding="async"
                // An image the server cannot read leaves the card without a cover, not a broken icon.
                onError={(e) => (e.currentTarget.style.display = 'none')}
              />
            )}
            <div className="card-head">
              <Link to={`/projects/${project.id}/breakdown/${item.id}`} className="card-title">
                {item.title}
              </Link>
              <Link
                to={`/projects/${project.id}/breakdown/${item.id}`}
                className="card-open"
                aria-label={t('Open {title} in the Breakdown', { title: item.title })}
                title={t('Open in the Breakdown')}
              >
                {/* One node splitting into three: what the Breakdown does to an item. */}
                <svg
                  viewBox="0 0 16 16"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="5.5" y="1.5" width="5" height="3.5" rx="1" />
                  <path d="M8 5v3M2.75 10.5V8h10.5v2.5M8 8v2.5" />
                  <rect x="1" y="10.5" width="3.5" height="3.5" rx="1" />
                  <rect x="6.25" y="10.5" width="3.5" height="3.5" rx="1" />
                  <rect x="11.5" y="10.5" width="3.5" height="3.5" rx="1" />
                </svg>
              </Link>
              {canManage && item.state === 'open' && (
                <ActionMenu label={t('{title} actions', { title: item.title })}>
                  <button
                    type="button"
                    data-close-menu
                    onClick={() => moveBy(item, -1)}
                    // Up and down are places among all the lane's cards, not the ones showing.
                    disabled={filtering || index === 0}
                    aria-label={t('Move {title} up', { title: item.title })}
                  >
                    <span aria-hidden="true">↑</span> {t('Move up')}
                  </button>
                  <button
                    type="button"
                    data-close-menu
                    onClick={() => moveBy(item, 1)}
                    disabled={filtering || index === count - 1}
                    aria-label={t('Move {title} down', { title: item.title })}
                  >
                    <span aria-hidden="true">↓</span> {t('Move down')}
                  </button>
                  <label className="menu-field">
                    {t('Category')}
                    <select
                      aria-label={t('Move {title} to category', { title: item.title })}
                      value={item.category}
                      onChange={(e) =>
                        void move(item, e.target.value as MoscowCategory, null, null)
                      }
                    >
                      {MOSCOW_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {t(CATEGORY_LABELS[c])}
                        </option>
                      ))}
                    </select>
                  </label>
                </ActionMenu>
              )}
            </div>
            <div className="card-foot">
              <div className="card-meta">
                {item.taskCounts.total > 0 ? (
                  <span className="task-progress" title={t('Completed tasks / all tasks')}>
                    <progress value={item.taskCounts.completed} max={item.taskCounts.total} />
                    {t('{completed}/{total} tasks', {
                      completed: item.taskCounts.completed,
                      total: item.taskCounts.total,
                    })}
                  </span>
                ) : (
                  <span className="muted">{t('No tasks yet')}</span>
                )}
                {item.activeBoard && (
                  <span className="badge">{t('On {name}', { name: item.activeBoard.name })}</span>
                )}
                {item.state === 'ready_for_review' && (
                  <span className="badge">{t('Awaiting acceptance')}</span>
                )}
                {item.state === 'done' && <span className="badge done">{t('Accepted')}</span>}
                {uploading === item.id && <span role="status">{t('Uploading…')}</span>}
                {item.state !== 'open' && (
                  <span className="muted">{t(CATEGORY_LABELS[item.category])}</span>
                )}
              </div>
              {/* The way onto the Workboard. With several boards this button opens a choice of board. */}
              {canSelectScope &&
                board &&
                item.state === 'open' &&
                item.category !== 'wont' &&
                !item.activeBoard &&
                activating !== item.id && (
                  <button
                    type="button"
                    className={`to-board${board.nextEligible?.id === item.id ? ' next' : ''}`}
                    disabled={board.counts.scopeItems >= board.scopeLimit}
                    title={
                      board.counts.scopeItems >= board.scopeLimit
                        ? t('Scope limit reached ({count}/{limit})', {
                            count: board.counts.scopeItems,
                            limit: board.scopeLimit,
                          })
                        : board.nextEligible?.id === item.id
                          ? t('Add to {board} · next in priority', { board: board.name })
                          : board.nextEligible
                            ? t('Add to {board} · “{title}” is next in priority', {
                                board: board.name,
                                title: board.nextEligible.title,
                              })
                            : t('Add to {board}', { board: board.name })
                    }
                    onClick={() => setActivating(item.id)}
                    aria-label={t('Add {title} to Workboard', { title: item.title })}
                  >
                    <svg
                      viewBox="0 0 16 16"
                      width="16"
                      height="16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 8h10M9 4l4 4-4 4" />
                    </svg>
                  </button>
                )}
            </div>
            {activating === item.id && board && (
              <div
                className="confirm small"
                role="group"
                aria-label={t('Activate {title}', { title: item.title })}
              >
                <p>
                  {tj(
                    'Joins the scope of <1>{board}</1>; its unfinished tasks enter the To Do columns, and tasks added later in the Breakdown join the board too.',
                    { board: board.name },
                    { 1: (s) => <strong>{s}</strong> },
                  )}
                </p>
                <button
                  type="button"
                  className="primary"
                  onClick={() =>
                    void run(() => api.addToScope(project.id, board.id, item.id)).then(() =>
                      setActivating(null),
                    )
                  }
                >
                  {t('Activate')}
                </button>
                <button type="button" onClick={() => setActivating(null)}>
                  {t('Cancel')}
                </button>
              </div>
            )}
          </>
        )}
      />
    </div>
  );
}

function AddItemForm({
  category,
  onAdd,
}: {
  category: MoscowCategory;
  onAdd: (title: string) => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const value = title.trim();
    if (!value) return;
    setTitle('');
    await onAdd(value);
  }
  return (
    <form
      className="add-item"
      onSubmit={submit}
      aria-label={t('Add item to {category}', { category: t(CATEGORY_LABELS[category]) })}
    >
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={t('New backlog item')}
        aria-label={t('New item in {category}', { category: t(CATEGORY_LABELS[category]) })}
        maxLength={500}
      />
      <button type="submit" disabled={title.trim() === ''}>
        {t('Add')}
      </button>
    </form>
  );
}
