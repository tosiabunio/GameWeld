import { AddScopeDialog } from '../components/AddScopeDialog.tsx';
import { CardIcon } from '../components/CardIcon.tsx';
import type { BacklogItem, BacklogLane, ScopeSummary, MoscowCategory } from '@gameweld/domain';
import {
  BACKLOG_LANES,
  CATEGORY_LABELS,
  LANE_LABELS,
  laneOf,
  MOSCOW_CATEGORIES,
} from '@gameweld/domain';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api.ts';
import { backlogFiltersOn, matchesItem, useCardFilters } from '../cardFilters.ts';
import { QuickAdd } from '../components/QuickAdd.tsx';
import { ActionMenu } from '../components/ActionMenu.tsx';
import { CardFilterControls, CardFilterRow } from '../components/CardFilterBar.tsx';
import { CardLanes, type Lane } from '../components/CardLanes.tsx';
import { coverImages, NOT_A_COVER_IMAGE } from '../components/coverDrop.ts';
import { DisplayMenu } from '../components/DisplayMenu.tsx';
import { useDisplayOptions } from '../displayOptions.ts';
import { acceptedMonth, acceptedMonthKey, recentCount } from '../doneWindow.ts';
import { LoadError } from '../components/LoadError.tsx';
import { LocaleContext, t, tp } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { LANE_PAGE } from '../lanePaging.ts';
import { useDoneHistory } from '../useDoneHistory.ts';
import { useProject } from './ProjectPage.tsx';

const isCategory = (lane: string): lane is MoscowCategory =>
  (MOSCOW_CATEGORIES as readonly string[]).includes(lane);

function canAddToScope(item: BacklogItem) {
  return item.state === 'open' && item.category !== 'wont' && !item.activeBoard;
}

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
  const [activating, setActivating] = useState<{ boardId: string; itemId: string } | null>(null);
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
      setActivating((current) =>
        current &&
        current.boardId === nextBoard?.id &&
        nextItems.some((item) => item.id === current.itemId && canAddToScope(item))
          ? current
          : null,
      );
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
    let ok = true;
    setError(null);
    try {
      await action();
    } catch (e) {
      ok = false;
      setError('Something went wrong', e);
    }
    setRevision((v) => v + 1);
    await reload();
    return ok;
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
  ) =>
    run(() => api.moveItem(project.id, item.id, { category, afterId, beforeId })).then(
      () => undefined,
    );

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
                <QuickAdd
                  priority={lane}
                  scope={'new-item:' + project.id + ':' + lane}
                  label={t('Add item to {category}', { category: t(CATEGORY_LABELS[lane]) })}
                  field={t('New item in {category}', { category: t(CATEGORY_LABELS[lane]) })}
                  placeholder={t('New item')}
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
  const selected =
    activating && board?.id === activating.boardId && canSelectScope
      ? items.find((item) => item.id === activating.itemId && canAddToScope(item))
      : null;
  return (
    <div className="backlog" data-testid="backlog">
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
        renderCard={(item) => (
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
                <BacklogItemActions
                  item={item}
                  lane={grouped.get(item.category)!}
                  filtering={filtering}
                  onShift={(delta) => moveBy(item, delta)}
                  onCategory={(category) => void move(item, category, null, null)}
                  detailsPath={`/projects/${project.id}/breakdown/${item.id}`}
                />
              )}
            </div>
            <div className="card-foot">
              <div className="card-meta">
                {item.taskCounts.total > 0 ? (
                  <span className="task-progress" title={t('Completed tasks / all tasks')}>
                    <progress
                      aria-hidden="true"
                      value={item.taskCounts.completed}
                      max={item.taskCounts.total}
                    />
                    {t('{completed}/{total} tasks', {
                      completed: item.taskCounts.completed,
                      total: item.taskCounts.total,
                    })}
                  </span>
                ) : (
                  <>
                    <CardIcon name="list" />
                    {t('No tasks yet')}
                  </>
                )}
              </div>
              <div className="backlog-status">
                {item.activeBoard && (
                  <span className="badge">
                    <CardIcon name="board" />
                    {t('On {name}', { name: item.activeBoard.name })}
                  </span>
                )}
                {item.state === 'ready_for_review' && (
                  <span className="badge warn">
                    <CardIcon name="review" />
                    {t('Awaiting acceptance')}
                  </span>
                )}
                {item.state === 'done' && (
                  <span className="badge done">
                    <CardIcon name="done" />
                    {t('Accepted')}
                  </span>
                )}
                {uploading === item.id && <span role="status">{t('Uploading…')}</span>}
                {item.state !== 'open' && (
                  <span className="muted">{t(CATEGORY_LABELS[item.category])}</span>
                )}
                {canSelectScope && board && canAddToScope(item) && (
                  <>
                    {board.nextEligible?.id === item.id && (
                      <span className="next-item">{t('Next')}</span>
                    )}
                    <button
                      type="button"
                      className={`to-board${board.nextEligible?.id === item.id ? ' next' : ''}`}
                      aria-haspopup="dialog"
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
                      onClick={() => setActivating({ boardId: board.id, itemId: item.id })}
                      aria-label={t('Add {title} to Workboard', { title: item.title })}
                    >
                      {t('To Workboard')}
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
                  </>
                )}
              </div>
            </div>
          </>
        )}
      />
      {board && selected && (
        <AddScopeDialog
          key={selected.id}
          board={board}
          item={selected}
          error={error}
          onDismiss={() => setActivating(null)}
          onAdd={() => run(() => api.addToScope(project.id, board.id, selected.id))}
        />
      )}
    </div>
  );
}

function CategoryStamp({ category }: { category: MoscowCategory }) {
  return (
    <span aria-hidden="true" className={`stamp mark-${category}`}>
      {category.charAt(0).toUpperCase()}
    </span>
  );
}

function BacklogItemActions({
  item,
  lane,
  filtering,
  onShift,
  onCategory,
  detailsPath,
}: {
  item: BacklogItem;
  lane: readonly BacklogItem[];
  filtering: boolean;
  onShift: (delta: -1 | 1) => void;
  onCategory: (category: MoscowCategory) => void;
  detailsPath: string;
}) {
  const [open, setOpen] = useState(false);
  // Positions include hidden cards. Only look up the item whose menu is open.
  const index = open ? lane.findIndex((entry) => entry.id === item.id) : -1;
  return (
    <ActionMenu
      label={t('{title} actions', { title: item.title })}
      popoverClassName="options-popover board-actions item-menu"
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
    >
      {open && index >= 0 && (
        <>
          <div className="actions-head">
            <CategoryStamp category={item.category} />
            <div className="head-copy">
              <strong>{t('Item actions')}</strong>
              <span className="item-name">{item.title}</span>
            </div>
            <button
              type="button"
              className="quiet dismiss"
              autoFocus
              aria-label={t('Close')}
              data-close-menu
            >
              <CardIcon name="close" size={18} />
            </button>
          </div>
          <div className="actions-body">
            <div className="subhead">
              {t('Position in category')}
              <span className="position-number">
                {t('{position} of {total}', { position: index + 1, total: lane.length })}
              </span>
            </div>
            <div className="item-grid">
              <button
                type="button"
                className="shift"
                data-close-menu
                disabled={filtering || index === 0}
                aria-label={t('Move {title} up', { title: item.title })}
                onClick={() => onShift(-1)}
              >
                <span className="symbol">
                  <CardIcon name="up" size={16} />
                </span>
                {t('Move up')}
              </button>
              <button
                type="button"
                className="shift"
                data-close-menu
                disabled={filtering || index === lane.length - 1}
                aria-label={t('Move {title} down', { title: item.title })}
                onClick={() => onShift(1)}
              >
                <span className="symbol">
                  <CardIcon name="arrowDown" size={16} />
                </span>
                {t('Move down')}
              </button>
            </div>
            {(filtering || lane.length === 1) && (
              <div className="reason">
                <span className="symbol">
                  <CardIcon name="lock" />
                </span>
                <span>
                  {filtering
                    ? t('Clear filters and search to reorder items.')
                    : t('This is the only item in this category.')}
                </span>
              </div>
            )}
            <div className="subhead category-caption">{t('MoSCoW category')}</div>
            <div
              className="item-grid"
              role="group"
              aria-label={t('Move {title} to category', { title: item.title })}
            >
              {MOSCOW_CATEGORIES.map((category) => {
                const current = item.category === category;
                return (
                  <button
                    type="button"
                    key={category}
                    className="category-option"
                    data-close-menu
                    aria-pressed={current}
                    onClick={() => {
                      if (!current) onCategory(category);
                    }}
                  >
                    <CategoryStamp category={category} />
                    <span>{t(CATEGORY_LABELS[category])}</span>
                    {current && (
                      <span className="symbol check">
                        <CardIcon name="done" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="help">
              {t('Changing the category moves this item to the end of the new list.')}
            </div>
          </div>
          <Link className="go-to-item" to={detailsPath} data-close-menu>
            <CardIcon name="breakdown" size={17} />
            {t('Open in the Breakdown')}
            <span className="symbol next">
              <CardIcon name="next" size={16} />
            </span>
          </Link>
        </>
      )}
    </ActionMenu>
  );
}
