import { ArchivedBoards, useBoardList } from '../components/ArchivedBoards.tsx';
import { ArchiveBoardDialog } from '../components/ArchiveBoardDialog.tsx';
import { BoardActionHeader, BoardChoice } from '../components/BoardActions.tsx';
import { CardIcon } from '../components/CardIcon.tsx';
import { useLocalDay } from '../localDay.tsx';
import type { BoardCard, BoardColumn, BoardView, TaskCategory } from '@gameweld/domain';
import { TASK_CATEGORY_LABELS, todoKindFor } from '@gameweld/domain';
import { useCallback, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import { Link, useParams } from 'react-router';
import { api, ApiError } from '../api.ts';
import { assignable } from '../assignees.ts';
import { boardFiltersOn, boardItemsOf, matchesCard, useCardFilters } from '../cardFilters.ts';
import { ActionMenu, type ActionMenuHandle } from '../components/ActionMenu.tsx';
import { CardFilterControls, CardFilterRow } from '../components/CardFilterBar.tsx';
import { AssigneePicker } from '../components/AssigneePicker.tsx';
import { CardLanes, type Lane } from '../components/CardLanes.tsx';
import { ChecklistProgress } from '../components/Checklist.tsx';
import { NewCardForm } from '../components/NewCardForm.tsx';
import { DateInput } from '../components/DateInput.tsx';
import { coverImages, NOT_A_COVER_IMAGE } from '../components/coverDrop.ts';
import { DeleteColumnDialog } from '../components/DeleteColumnDialog.tsx';
import { DisplayMenu } from '../components/DisplayMenu.tsx';
import { History } from '../components/History.tsx';
import { LoadError } from '../components/LoadError.tsx';
import { RemoveScopeDialog } from '../components/RemoveScopeDialog.tsx';
import { ScopeMenu } from '../components/ScopeMenu.tsx';
import { RequestsPanel } from '../components/RequestsPanel.tsx';
import {
  daysUntil,
  formatDay,
  parseDay,
  LabelChips,
  TaskFlags,
} from '../components/TaskBadges.tsx';
import { formatDate, t, tp } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { useTaskLinks, type TaskLinkState } from '../taskLinks.ts';
import { useProject } from './ProjectPage.tsx';

interface DeletedTask {
  title: string;
  item: string;
  link: { to: string; state: TaskLinkState };
}

/**
 * The project's active Workboard, or, under its own address, one that was archived. An archived
 * board is history: the same page shows it, and nothing on it can be changed, which the page
 * already holds to wherever it asks whether the board is active.
 */
export function WorkboardPage() {
  const { project, reload: reloadProject, dataVersion } = useProject();
  const { boardId } = useParams<{ boardId?: string }>();
  const canManage = project.permissions['board.manage'];
  const [board, setBoard] = useState<BoardView | null | undefined>(undefined);
  const boardList = useBoardList(project.id, board === null ? null : board?.id);
  const [error, setError] = useErrorMessage();
  // Why the board could not be loaded, apart from what an action on it answered.
  const [loadError, setLoadError] = useErrorMessage();
  const [notice, setNotice] = useState<DeletedTask | null>(null);

  const reload = useCallback(async () => {
    try {
      setBoard(boardId ? await api.board(project.id, boardId) : await api.activeBoard(project.id));
      setLoadError(null);
    } catch (e) {
      const missing = e instanceof ApiError && e.status === 404;
      // A board asked for by its address that is not there is shown as such. Any other failure
      // (the network, a restart of the server) says nothing about the board: what is on screen
      // stays, if it is what was asked for, and never gives way to "No active Workboard".
      if (missing && boardId) setBoard(null);
      else
        setBoard((shown) => {
          if (shown === undefined) return undefined;
          const asked =
            shown === null ? !boardId : boardId ? shown.id === boardId : shown.state === 'active';
          return asked ? shown : undefined;
        });
      setLoadError(
        missing && boardId ? 'That Workboard does not exist.' : 'Could not load the Workboard',
      );
    }
  }, [project.id, boardId]);

  // Also after a task's window, open over the board, changed something.
  useEffect(() => {
    void reload();
  }, [reload, dataVersion]);

  /** Runs a board mutation; every endpoint returns the fresh view, and conflicts reload. */
  async function run(action: () => Promise<BoardView | void>): Promise<boolean> {
    setError(null);
    setNotice(null);
    try {
      const next = await action();
      if (next) {
        setBoard(next);
        setLoadError(null);
      } else await reload();
      return true;
    } catch (e) {
      setError('Something went wrong', e);
      await reload();
      return false;
    }
  }

  if (board === undefined)
    return loadError ? (
      <LoadError message={loadError} retry={() => void reload()} />
    ) : (
      <p>{t('Loading…')}</p>
    );

  if (board === null && boardId) {
    return (
      <div className="panel">
        <p className="error">{loadError ?? error}</p>
        <Link to={`/projects/${project.id}/board`}>{t('← The active Workboard')}</Link>
      </div>
    );
  }
  if (board === null) {
    return (
      <div className="board-start">
        <section className="board-start-card">
          <h2 className="board-start-title">
            <CardIcon name="board" size={20} />
            {canManage ? t('New Workboard') : t('No active Workboard')}
          </h2>
          <p className="board-start-description">
            {canManage
              ? t('Plan a sprint, a milestone or ongoing work.')
              : t('The Game Director will create a Workboard when the team is ready to plan.')}
          </p>
          {loadError && <LoadError message={loadError} retry={() => void reload()} />}
          {canManage && (
            <CreateBoardForm
              onCreate={(name) => run(() => api.createBoard(project.id, { name }))}
              error={error}
            />
          )}
        </section>
        <ArchivedBoards list={boardList} />
      </div>
    );
  }

  return (
    <div className="workboard" data-testid="workboard">
      <BoardHeader
        hasActive={boardList.hasActive}
        key={'header:' + board.id}
        error={error}
        board={board}
        onSaved={run}
        onArchived={async () => {
          // Under the active board's address there is now no board; the archived one is a link.
          await reloadProject();
          await reload();
        }}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {loadError && <LoadError message={loadError} retry={() => void reload()} />}
      {notice && (
        <p className="notice info" role="status" data-testid="board-notice">
          {t('“{title}” deleted from “{item}”.', { title: notice.title, item: notice.item })}{' '}
          <Link {...notice.link}>{t('View deleted task')}</Link>
        </p>
      )}
      <Columns board={board} error={error} onChange={run} onNotice={setNotice} onError={setError} />
      <RequestsPanel key={'requests:' + board.id} board={board} onBoardChanged={reload} />
      {project.permissions['project.history'] && (
        <History
          key={'history:' + board.id}
          columns={board.columns}
          query={{ entityType: 'workboard', entityId: board.id }}
        />
      )}
      <ArchivedBoards list={boardList} />
    </div>
  );
}

function CreateBoardForm({
  onCreate,
  error,
}: {
  onCreate: (name: string) => Promise<boolean>;
  error: string | null;
}) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  return (
    <>
      <form
        className="form board-start-form"
        onSubmit={(e: SubmitEvent) => {
          e.preventDefault();
          if (saving || !name.trim()) return;
          setSaving(true);
          void onCreate(name.trim()).finally(() => setSaving(false));
        }}
        aria-label={t('Create Workboard')}
      >
        <BoardNameField
          label={t('Workboard name')}
          placeholder={t('e.g. Level prototype')}
          name={name}
          setName={setName}
          limit={200}
          saving={saving}
          autoFocus={false}
          required
        />
        {error && (
          <p className="error" role="alert">
            <CardIcon name="warning" />
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={saving || !name.trim()}>
          <CardIcon name="add" size={16} />
          {t('Create Workboard')}
        </button>
      </form>
      <footer className="board-start-hint">
        <CardIcon name="calendar" size={15} />
        <span>{t('The name doesn’t set a deadline. You can add an end date later.')}</span>
      </footer>
    </>
  );
}

function BoardNameField({
  label,
  placeholder,
  autoFocus = true,
  required = false,
  name,
  setName,
  limit,
  saving,
}: {
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
  required?: boolean;
  name: string;
  setName: (name: string) => void;
  limit: number;
  saving: boolean;
}) {
  return (
    <label className="board-name">
      <span className="caption">
        {label}
        <span className="length" aria-hidden="true">
          {name.length} / {limit}
        </span>
      </span>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label={label}
        maxLength={limit}
        disabled={saving}
        placeholder={placeholder}
        required={required}
        autoFocus={autoFocus}
      />
    </label>
  );
}

function BoardHeader({
  board,
  hasActive,
  error,
  onSaved,
  onArchived,
}: {
  board: BoardView;
  hasActive: boolean;
  error: string | null;
  onSaved: (action: () => Promise<BoardView | void>) => Promise<boolean>;
  onArchived: () => Promise<void>;
}) {
  const { project } = useProject();
  const canManage = project.permissions['board.manage'];
  const actions = useRef<ActionMenuHandle>(null);
  const [step, setStep] = useState<'menu' | 'rename'>('menu');
  const [archiving, setArchiving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const canRemove = project.permissions['board.select_scope'] && board.state === 'active';
  const removing =
    removingId && canRemove ? board.scope.find((item) => item.id === removingId) : undefined;
  const [name, setName] = useState(board.name);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const editable = canManage && board.state === 'active';

  function rename() {
    setName(board.name);
    setFailed(false);
    setStep('rename');
    actions.current?.show();
  }

  async function save(action: 'rename' | 'archive') {
    if (saving || !editable || (action === 'rename' && !name.trim())) return;
    setSaving(true);
    setFailed(false);
    try {
      const ok = await onSaved(() =>
        action === 'archive'
          ? api.archiveBoard(project.id, board.id, { returnUnfinished: true })
          : api.updateBoard(project.id, board.id, { version: board.version, name: name.trim() }),
      );
      if (!ok) {
        setFailed(true);
        return;
      }
      if (action === 'archive') {
        setArchiving(false);
        await onArchived();
      } else actions.current?.close();
    } finally {
      setSaving(false);
    }
  }

  const boardItems = useMemo(() => boardItemsOf(board), [board]);
  const c = board.counts;
  const done = c.placedTasks - c.unfinishedTasks;
  const archived = board.state === 'archived';
  const dateOptions = { year: 'numeric', month: 'short', day: 'numeric' } as const;
  const counts = (
    <div className="muted board-counts" data-testid="board-counts">
      <ScopeMenu board={board} onRemove={canRemove ? setRemovingId : undefined} />
      {archived ? (
        board.endsOn && (
          <span data-testid="board-end">
            <CardIcon name="calendar" size={14} />
            {t('End date · {date}', { date: formatDate(parseDay(board.endsOn), dateOptions) })}
          </span>
        )
      ) : (
        <BoardEnd board={board} canManage={canManage} onChange={onSaved} />
      )}
      {c.acceptedItems > 0 && <span>{t('{n} accepted', { n: c.acceptedItems })}</span>}
      {c.outOfScopeTasks > 0 && (
        <span>
          <strong>{c.outOfScopeTasks}</strong> {tp(c.outOfScopeTasks, 'out-of-scope task')}
        </span>
      )}
      {archived ? (
        c.placedTasks ? (
          <span className="snapshot-count">
            <CardIcon name="complete" size={15} />
            {t('Completed')} <strong>{done}</strong>
          </span>
        ) : (
          <span>
            <CardIcon name="inbox" size={15} />
            {t('No cards')}
          </span>
        )
      ) : (
        <span className="task-progress">
          {c.placedTasks > 0 && <progress aria-hidden="true" value={done} max={c.placedTasks} />}
          {t('{done}/{placed} tasks done', {
            done,
            placed: c.placedTasks,
          })}
        </span>
      )}
      {c.pendingRequests > 0 && (
        <span>
          <strong>{c.pendingRequests}</strong> {tp(c.pendingRequests, 'pending request')}
        </span>
      )}
    </div>
  );
  const controls = (
    <>
      <CardFilterControls
        projectId={project.id}
        people={project.members}
        boardItems={boardItems}
        labels={project.labels}
      />
      <DisplayMenu />
    </>
  );
  if (archived) {
    return (
      <header className="section-head board-header snapshot" data-testid="archived-notice">
        <div className="snapshot-meta">
          <span className="snapshot-when">
            <CardIcon name="archive" size={17} />
            <strong>{t('Archives')}</strong>
            {board.archivedAt && (
              <time dateTime={board.archivedAt}>{formatDate(board.archivedAt, dateOptions)}</time>
            )}
          </span>
          <span className="snapshot-lock">
            <CardIcon name="lock" size={14} />
            {t('Read-only')}
          </span>
        </div>
        <div className="snapshot-body">
          <h2>{board.name}</h2>
          {board.description && <div className="snapshot-desc">{board.description}</div>}
          {counts}
        </div>
        <div className="snapshot-bar">
          <Link className="snapshot-return" to={`/projects/${project.id}/board`}>
            <CardIcon name="withdraw" size={15} />
            {hasActive ? t('Active Workboard') : t('Back to Workboard')}
          </Link>
          <div className="row page-controls">{controls}</div>
        </div>
      </header>
    );
  }
  return (
    <header className="section-head board-header">
      <div className="section-head-title">
        <h2>
          {editable ? (
            <button
              type="button"
              className="title-edit"
              title={t('Click to rename this Workboard')}
              disabled={saving}
              onClick={rename}
            >
              {board.name}{' '}
              <span className="pencil" aria-hidden="true">
                ✎
              </span>
            </button>
          ) : (
            board.name
          )}
        </h2>
        {counts}
      </div>
      <div className="row page-controls">
        {controls}
        {editable && (
          <ActionMenu
            ref={actions}
            label={t('Workboard actions')}
            popoverClassName={`options-popover board-actions ${step}`}
            onClose={() => setStep('menu')}
          >
            <BoardActionHeader
              icon={step === 'menu' ? 'board' : 'edit'}
              title={step === 'menu' ? t('Workboard actions') : t('Rename Workboard')}
            >
              <span title={board.name}>{board.name}</span>
            </BoardActionHeader>
            {step === 'menu' ? (
              <div className="actions-body">
                <BoardChoice
                  icon="edit"
                  label={t('Rename')}
                  description={t('The whole team will see the new name.')}
                  disabled={saving}
                  onClick={rename}
                />
                <BoardChoice
                  icon="archive"
                  label={t('Archive Workboard')}
                  description={t('The Workboard will become read-only.')}
                  disabled={saving}
                  onClick={() => {
                    setFailed(false);
                    actions.current?.close();
                    setArchiving(true);
                  }}
                />
              </div>
            ) : (
              <form
                aria-label={t('Rename Workboard')}
                aria-busy={saving}
                onSubmit={(event) => {
                  event.preventDefault();
                  void save('rename');
                }}
              >
                <div className="actions-body">
                  <BoardNameField
                    label={t('Workboard name')}
                    name={name}
                    setName={setName}
                    limit={200}
                    saving={saving}
                  />
                  <div className="notice-line">
                    <CardIcon name="team" size={15} />
                    {t('The whole team will see the new name.')}
                  </div>
                  {failed && error && <p className="error">{error}</p>}
                </div>
                <div className="action-foot">
                  <button type="button" data-close-menu>
                    {t('Cancel')}
                  </button>
                  <button type="submit" className="primary" disabled={saving || !name.trim()}>
                    <CardIcon name="done" />
                    {t('Save')}
                  </button>
                </div>
              </form>
            )}
          </ActionMenu>
        )}
      </div>
      {removing && (
        <RemoveScopeDialog
          key={removing.id}
          board={board}
          item={removing}
          error={error}
          onDismiss={() => setRemovingId(null)}
          onRemove={(returnTasks) =>
            onSaved(() => api.removeFromScope(project.id, board.id, removing.id, { returnTasks }))
          }
        />
      )}
      {editable && archiving && (
        <ArchiveBoardDialog
          board={board}
          saving={saving}
          error={failed ? error : null}
          onDismiss={() => setArchiving(false)}
          onConfirm={() => void save('archive')}
        />
      )}
    </header>
  );
}

/**
 * The optional end of the period the board covers. The product infers nothing from it: it is
 * there so that everyone sees the same day, and how far off it is.
 */
function BoardEnd({
  board,
  canManage,
  onChange,
}: {
  board: BoardView;
  canManage: boolean;
  onChange: (action: () => Promise<BoardView | void>) => Promise<boolean>;
}) {
  const { project } = useProject();
  const today = useLocalDay();
  const left = board.endsOn ? daysUntil(board.endsOn, today) : null;
  const text =
    board.endsOn === null || left === null
      ? t('Set an end date')
      : left < 0
        ? t('Ends {day} · {n} {days} ago', {
            day: formatDay(board.endsOn),
            n: -left,
            days: tp(-left, 'day'),
          })
        : left === 0
          ? t('Ends {day} · today', { day: formatDay(board.endsOn) })
          : t('Ends {day} · {n} {days} left', {
              day: formatDay(board.endsOn),
              n: left,
              days: tp(left, 'day'),
            });
  const editable = canManage && board.state === 'active';
  if (!editable) return board.endsOn ? <span data-testid="board-end">{text}</span> : null;
  const save = (endsOn: string | null) =>
    onChange(() => api.updateBoard(project.id, board.id, { version: board.version, endsOn }));
  return (
    <ActionMenu
      label={text}
      triggerClassName={`scope-pill${board.endsOn ? '' : ' unset'}`}
      triggerContent={<span data-testid="board-end">{text}</span>}
      align="start"
    >
      <label className="menu-field first">
        {t('The Workboard ends on')}
        <DateInput value={board.endsOn} onCommit={save} />
      </label>
      {board.endsOn && (
        <button type="button" data-close-menu onClick={() => void save(null)}>
          {t('Clear the date')}
        </button>
      )}
      <p className="menu-note">{t('Only a date for everyone to see; nothing happens on it.')}</p>
    </ActionMenu>
  );
}

function Columns({
  board,
  error,
  onChange,
  onNotice,
  onError,
}: {
  error: string | null;
  board: BoardView;
  onChange: (action: () => Promise<BoardView | void>) => Promise<boolean>;
  onNotice: (notice: DeletedTask) => void;
  onError: (key: string) => void;
}) {
  const { project } = useProject();
  const tasks = useTaskLinks(project.id);
  const [uploading, setUploading] = useState<string | null>(null);
  const canWork = project.permissions['task.work'] && board.state === 'active';
  const canComplete = project.permissions['task.complete'];
  const canDelete = project.permissions['backlog.manage'] && board.state === 'active';
  const canManage = project.permissions['board.manage'] && board.state === 'active';
  const columnById = useMemo(() => new Map(board.columns.map((c) => [c.id, c])), [board.columns]);
  const [filters, changeFilters] = useCardFilters(project.id);
  const filtering = boardFiltersOn(filters);
  const boardItems = useMemo(() => boardItemsOf(board), [board]);
  // An item that left the board cannot be chosen again, so it must not go on filtering unseen.
  useEffect(() => {
    if (filters.itemId && !boardItems.some((item) => item.id === filters.itemId))
      changeFilters({ itemId: '' });
  }, [filters.itemId, boardItems, changeFilters]);

  const canDrop = (card: BoardCard, columnId: string) => {
    const target = columnById.get(columnId);
    if (!target) return false;
    if (target.kind.startsWith('todo_') && target.kind !== todoKindFor(card.category)) return false;
    const from = columnById.get(card.placement!.columnId);
    if ((target.kind === 'done') !== (from?.kind === 'done') && !canComplete) return false;
    return true;
  };

  /** Dropped images become the task's attachments; the server makes the last one the cover. */
  async function attachImages(card: BoardCard, files: File[]) {
    const images = coverImages(files);
    if (images.length === 0) {
      onError(NOT_A_COVER_IMAGE);
      return;
    }
    setUploading(card.id);
    await onChange(async () => {
      for (const file of images) await api.uploadAttachment(project.id, { taskId: card.id }, file);
    });
    setUploading(null);
  }

  const lanes: Lane<BoardCard>[] = board.columns.map((col, index) => ({
    id: col.id,
    title: col.name,
    ...(canManage
      ? { titleNode: <ColumnTitle column={col} board={board} onChange={onChange} /> }
      : {}),
    items: filtering
      ? (board.cards[col.id] ?? []).filter((card) => matchesCard(card, filters))
      : (board.cards[col.id] ?? []),
    total: (board.cards[col.id] ?? []).length,
    droppable: canWork,
    className: `column kind-${col.kind}`,
    actions: canManage ? (
      <ColumnActions
        column={col}
        next={board.columns[index + 1]}
        board={board}
        error={error}
        onChange={onChange}
      />
    ) : undefined,
    footer:
      canWork && col.kind.startsWith('todo_') ? (
        <NewCardForm
          key={board.id + col.id}
          board={board}
          category={col.kind.slice(5) as TaskCategory}
          onCreate={(input) => onChange(() => api.createBoardTask(project.id, board.id, input))}
        />
      ) : undefined,
  }));

  return (
    <>
      <CardFilterRow
        projectId={project.id}
        board
        shown={lanes.reduce((sum, lane) => sum + lane.items.length, 0)}
        total={board.counts.placedTasks}
        noun={t('tasks')}
      />
      <CardLanes
        key={board.id}
        startWithCards={board.state === 'archived'}
        lanes={lanes}
        reorder={!filtering}
        collapseKey={`board:${board.id}`}
        canDrag={canWork}
        canDrop={canDrop}
        onFilesDrop={canWork ? (card, files) => void attachImages(card, files) : undefined}
        onCardClick={(card) => void tasks.open(card.id)}
        testIdPrefix="column"
        onMove={(card, columnId, afterId, beforeId) =>
          onChange(() =>
            api.movePlacement(project.id, board.id, card.id, { columnId, afterId, beforeId }),
          ).then(() => undefined)
        }
        renderCard={(card) => (
          <>
            {card.coverAttachmentId && (
              <img
                className="cover"
                src={api.coverUrl(project.id, card.coverAttachmentId)}
                alt=""
                loading="lazy"
                decoding="async"
                // An image the server cannot read leaves the card without a cover, not a broken icon.
                onError={(e) => (e.currentTarget.style.display = 'none')}
              />
            )}
            <div className="card-head">
              <Link {...tasks.link(card.id)} className="card-title">
                {card.title}
              </Link>
              {canDelete && (
                <BoardTaskActions
                  card={card}
                  error={error}
                  onOpenDetails={() => void tasks.open(card.id)}
                  onDelete={async () => {
                    const ok = await onChange(async () => {
                      await api.updateTask(project.id, card.id, {
                        version: card.version,
                        archived: true,
                      });
                    });
                    if (ok)
                      onNotice({
                        title: card.title,
                        item: card.itemTitle,
                        link: tasks.link(card.id),
                      });
                    return ok;
                  }}
                />
              )}
            </div>
            <div className="card-meta">
              <span className="card-parent">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m8 2 7 3.5L8 9 1 5.5Z M1 8l7 3.5L15 8 M1 10.5 8 14l7-3.5" />
                </svg>
                {card.itemTitle}
              </span>
              <TaskFlags task={card} />
              <ChecklistProgress checklist={card.checklist} />
              {card.outOfScope && <span className="badge warn">{t('Out of scope')}</span>}
              {uploading === card.id && <span role="status">{t('Uploading…')}</span>}
            </div>
            <LabelChips labels={card.labels} />
            <div className="card-bottom">
              <span className={`category-label cat-${card.category}`}>
                <CardIcon name={card.category} size={15} />
                {t(TASK_CATEGORY_LABELS[card.category])}
              </span>
              <AssigneePicker
                showName
                assignee={card.assignee}
                people={assignable(project.members)}
                taskTitle={card.title}
                onAssign={
                  canWork
                    ? (assigneeId) =>
                        onChange(async () => {
                          await api.updateTask(project.id, card.id, {
                            version: card.version,
                            assigneeId,
                          });
                        })
                    : undefined
                }
              />
            </div>
          </>
        )}
      />
    </>
  );
}

function BoardTaskActions({
  card,
  error,
  onOpenDetails,
  onDelete,
}: {
  card: BoardCard;
  error: string | null;
  onOpenDetails: () => void;
  onDelete: () => Promise<boolean>;
}) {
  const menu = useRef<ActionMenuHandle>(null);
  // Only mount the actions for the open card, even on a board with many tasks.
  const [step, setStep] = useState<'closed' | 'menu' | 'confirm'>('closed');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const confirming = step === 'confirm';

  async function remove() {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      if (await onDelete()) menu.current?.close();
      else setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ActionMenu
      ref={menu}
      label={t('{title} actions', { title: card.title })}
      triggerClassName="action-trigger board-task-trigger"
      popoverClassName={`options-popover board-actions board-task-menu ${confirming ? 'deletion' : 'menu cat-' + card.category}`}
      onOpen={() => {
        setFailed(false);
        setStep('menu');
      }}
      onClose={() => setStep('closed')}
    >
      {step !== 'closed' && (
        <BoardActionHeader
          icon={confirming ? 'trash' : card.category}
          title={confirming ? t('Delete task?') : t('Task actions')}
        >
          <span className="task-name">{card.title}</span>
        </BoardActionHeader>
      )}
      {step === 'menu' && (
        <div className="actions-body">
          <BoardChoice
            autoFocus
            icon="details"
            label={t('Open details')}
            description={t('Description, checklist and comments.')}
            onClick={() => {
              menu.current?.close();
              onOpenDetails();
            }}
          />
          <BoardChoice
            icon="trash"
            showNext
            label={t('Delete task')}
            description={t('You can restore this task later.')}
            accessibleName={t('Delete {title}', { title: card.title })}
            disabled={saving}
            onClick={() => setStep('confirm')}
          />
        </div>
      )}
      {confirming && (
        <div
          role="group"
          aria-label={t('Confirm deleting {title}', { title: card.title })}
          aria-busy={saving}
        >
          <div className="actions-body">
            <div className="impact">
              {t(
                'This task will leave the Workboard and no longer count toward completion of “{item}”.',
                { item: card.itemTitle },
              )}
            </div>
            <div className="restore-info">
              <CardIcon name="reset" size={17} />
              <span>{t('The task history will be kept. You can restore the task later.')}</span>
            </div>
            {failed && error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="action-foot">
            <button type="button" autoFocus data-close-menu>
              {t('Cancel')}
            </button>
            <button
              type="button"
              className="primary"
              disabled={saving}
              onClick={() => void remove()}
            >
              <CardIcon name="trash" size={15} />
              {t('Delete task')}
            </button>
          </div>
        </div>
      )}
    </ActionMenu>
  );
}

/**
 * A column's name, renamed where it stands: a click turns it into a field, Enter saves, Escape
 * or a click elsewhere leaves it as it was. The column's menu keeps its own "Rename".
 */
function ColumnTitle({
  column,
  board,
  onChange,
}: {
  column: BoardColumn;
  board: BoardView;
  onChange: (action: () => Promise<BoardView | void>) => Promise<boolean>;
}) {
  const { project } = useProject();
  const [name, setName] = useState<string | null>(null);
  if (name === null)
    return (
      <button
        type="button"
        className="title-edit lane-title-edit"
        title={t('Click to rename this column')}
        onClick={() => setName(column.name)}
      >
        {column.name}
      </button>
    );
  return (
    <form
      className="lane-title-form"
      aria-label={t('Rename {name}', { name: column.name })}
      onSubmit={(e) => {
        e.preventDefault();
        const next = name.trim();
        if (next === '' || next === column.name) return setName(null);
        void onChange(() =>
          api.updateColumn(project.id, board.id, column.id, {
            version: column.version,
            name: next,
          }),
        ).then(() => setName(null));
      }}
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setName(null)}
        onBlur={() => setName(null)}
        aria-label={t('Column name')}
        maxLength={100}
        autoFocus
      />
    </form>
  );
}

function ColumnActions({
  column,
  next,
  board,
  error,
  onChange,
}: {
  column: BoardColumn;
  next: BoardColumn | undefined;
  board: BoardView;
  error: string | null;
  onChange: (action: () => Promise<BoardView | void>) => Promise<boolean>;
}) {
  const { project } = useProject();
  const menu = useRef<ActionMenuHandle>(null);
  const [step, setStep] = useState<'menu' | 'rename' | 'add'>('menu');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const count = board.cards[column.id]?.length ?? 0;
  const intermediate = column.kind === 'intermediate';
  const canAdd = (intermediate || column.kind === 'todo_content') && next !== undefined;
  const adding = step === 'add';

  function edit(action: 'rename' | 'add') {
    setFailed(false);
    setName(action === 'rename' ? column.name : '');
    setStep(action);
  }

  async function apply(action: () => Promise<BoardView>) {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      if (await onChange(action)) menu.current?.close();
      else setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    if (adding && canAdd) {
      void apply(() =>
        api.createColumn(project.id, board.id, {
          name: trimmed,
          afterColumnId: intermediate ? column.id : null,
          beforeColumnId: next.kind === 'intermediate' ? next.id : null,
        }),
      );
    } else if (step === 'rename') {
      void apply(() =>
        api.updateColumn(project.id, board.id, column.id, {
          version: column.version,
          name: trimmed,
        }),
      );
    }
  }

  return (
    <>
      <ActionMenu
        ref={menu}
        label={t('{name} column actions', { name: column.name })}
        popoverClassName={`options-popover board-actions column-actions ${step}`}
        onClose={() => {
          setStep('menu');
          setFailed(false);
        }}
      >
        <BoardActionHeader
          icon={step === 'menu' ? 'board' : adding ? 'add' : 'edit'}
          title={
            step === 'menu' ? t('Column actions') : adding ? t('Add column') : t('Rename column')
          }
        >
          <span className="column-info">
            <span className="current-name" title={column.name}>
              {column.name}
            </span>
            <span className="column-count">
              · {count ? `${count} ${tp(count, 'task')}` : t('Empty column')}
            </span>
          </span>
        </BoardActionHeader>
        {step === 'menu' ? (
          <div className="actions-body">
            <BoardChoice
              icon="edit"
              label={t('Rename')}
              description={t('The whole team will see the new name.')}
              accessibleName={t('Rename column {name}', { name: column.name })}
              disabled={saving}
              onClick={() => edit('rename')}
            />
            {canAdd && (
              <BoardChoice
                icon="add"
                label={t('Add column to the right')}
                description={t('Before “{name}”.', { name: next.name })}
                accessibleName={t('Add column after {name}', { name: column.name })}
                disabled={saving}
                onClick={() => edit('add')}
              />
            )}
            {intermediate && (
              <BoardChoice
                icon={count ? 'lock' : 'trash'}
                label={t('Delete column')}
                description={
                  count ? t('See which tasks need to move first.') : t('This column is empty.')
                }
                accessibleName={t('Delete column {name}', { name: column.name })}
                showNext
                disabled={saving}
                onClick={() => {
                  menu.current?.close();
                  setDeleting(true);
                }}
              />
            )}
            {failed && error && <p className="error">{error}</p>}
          </div>
        ) : (
          <form
            aria-label={adding ? t('Add column') : t('Rename column {name}', { name: column.name })}
            aria-busy={saving}
            onSubmit={submit}
          >
            <div className="actions-body">
              <BoardNameField
                label={adding ? t('New column name') : t('Column name')}
                name={name}
                setName={setName}
                limit={100}
                saving={saving}
              />
              {adding && next ? (
                <>
                  <div className="placement-title">{t('Position on the Workboard')}</div>
                  <div className="column-order">
                    <span>{column.name}</span>
                    <span className="symbol">
                      <CardIcon name="next" size={13} />
                    </span>
                    <strong>{name.trim() || t('New column')}</strong>
                    <span className="symbol">
                      <CardIcon name="next" size={13} />
                    </span>
                    <span>{next.name}</span>
                  </div>
                </>
              ) : (
                <div className="notice-line">
                  <CardIcon name="team" size={15} />
                  {t('The whole team will see the new name.')}
                </div>
              )}
              {failed && error && <p className="error">{error}</p>}
            </div>
            <div className="action-foot">
              <button type="button" data-close-menu>
                {t('Cancel')}
              </button>
              <button
                type="submit"
                className="primary"
                disabled={saving || !name.trim() || (adding && !canAdd)}
              >
                <CardIcon name={adding ? 'add' : 'done'} />
                {adding ? t('Add') : t('Save')}
              </button>
            </div>
          </form>
        )}
      </ActionMenu>
      {intermediate && deleting && (
        <DeleteColumnDialog
          board={board}
          column={column}
          error={error}
          onDismiss={() => setDeleting(false)}
          onDelete={() => onChange(() => api.deleteColumn(project.id, board.id, column.id))}
        />
      )}
    </>
  );
}
