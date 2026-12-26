import { ActionMenu, type ActionMenuHandle } from './ActionMenu.tsx';
import { BoardActionHeader, BoardChoice } from './BoardActions.tsx';
import { CardIcon } from './CardIcon.tsx';
import { QuickAdd } from './QuickAdd.tsx';
import type { Task, TaskCategory } from '@gameweld/domain';
import { TASK_CATEGORIES, TASK_CATEGORY_LABELS } from '@gameweld/domain';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api.ts';
import { t, tp } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import type { useBreakdownTasks } from '../useBreakdownTasks.ts';
import { useProject } from '../pages/ProjectPage.tsx';
import { useCurrentUser } from '../session.tsx';
import { isCardClick, useTaskLinks } from '../taskLinks.ts';
import { AssigneePicker } from './AssigneePicker.tsx';
import { useCollapsedLanes } from './CardLanes.tsx';
import { ChecklistProgress } from './Checklist.tsx';
import { LoadError } from './LoadError.tsx';
import { LabelChips, TaskFlags } from './TaskBadges.tsx';
import { CardStatus } from './TaskStatus.tsx';

type BoardTarget = { id: string; name: string };

/** The three task groups of an item (Section 7), with inline creation for members. */
export function Breakdown({
  projectId,
  people,
  itemId,
  canWork,
  canPlaceOutside,
  activeBoard,
  itemArchived,
  taskList,
  onChanged,
}: {
  projectId: string;
  people: { userId: string; displayName: string; avatarUrl: string | null }[];
  itemId: string;
  canWork: boolean;
  /** Director permission to place tasks whose item is outside the board scope. */
  canPlaceOutside: boolean;
  /** The active board that includes this item, if any (null when out of scope or no board). */
  activeBoard: BoardTarget | null;
  itemArchived: boolean;
  taskList: ReturnType<typeof useBreakdownTasks>;
  onChanged: () => Promise<void>;
}) {
  const [collapsed, toggleLane] = useCollapsedLanes(`breakdown:${projectId}:${itemId}`);
  const { tasks, loadFailed, reload } = taskList;
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useErrorMessage();

  const { project, backlogVersion } = useProject();
  const canComplete = project.permissions['task.complete'];
  const taskLinks = useTaskLinks(projectId);

  const me = useCurrentUser();
  const [outsideBoard, setOutsideBoard] = useState<BoardTarget | null>(null);
  useEffect(() => {
    if (activeBoard || !canWork || itemArchived) {
      setOutsideBoard(null);
      return;
    }
    let current = true;
    // Only the active board's name and id are needed, not all its cards.
    api.boards(projectId).then(
      (boards) => {
        if (current) setOutsideBoard(boards.find((board) => board.state === 'active') ?? null);
      },
      () => {
        if (current) setOutsideBoard(null);
      },
    );
    return () => {
      current = false;
    };
  }, [activeBoard, projectId, canWork, itemArchived, backlogVersion]);
  const board = activeBoard ?? outsideBoard;

  async function act(action: () => Promise<unknown>, failure: string) {
    setError(null);
    try {
      await action();
      await reload();
      await onChanged();
      return true;
    } catch (e) {
      setError(failure, e);
      return false;
    }
  }

  async function add(category: TaskCategory, title: string) {
    setError(null);
    try {
      await api.createTask(projectId, itemId, { category, title });
      await reload();
      await onChanged();
      return true;
    } catch (e) {
      setError('Could not add the task', e);
      return false;
    }
  }

  if (tasks === null)
    return loadFailed ? (
      <LoadError message={t('Could not load the tasks')} retry={() => void reload()} />
    ) : (
      <p>{t('Loading…')}</p>
    );
  const archivedCount = tasks.filter((t) => t.archived).length;

  return (
    <div data-testid="breakdown">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="task-groups">
        {TASK_CATEGORIES.map((category) => {
          const group = tasks.filter(
            (t) => t.category === category && (showArchived || !t.archived),
          );
          const label = t(TASK_CATEGORY_LABELS[category]);
          return (
            <section
              key={category}
              className={`task-group lane cat-${category}${collapsed.has(category) ? ' collapsed' : ''}`}
              aria-label={t('{category} tasks', { category: label })}
              data-testid={`tasks-${category}`}
            >
              {collapsed.has(category) ? (
                <button
                  type="button"
                  className="lane-stub"
                  aria-expanded={false}
                  aria-label={t('Expand {category} tasks', { category: label })}
                  onClick={() => toggleLane(category)}
                >
                  <span className="count">{group.filter((t) => !t.archived).length}</span>
                  <span className="lane-stub-title">{label}</span>
                </button>
              ) : (
                <>
                  <div className="lane-head">
                    <h3>
                      <CardIcon name={category} size={16} />
                      {label}{' '}
                      <span className="count">{group.filter((t) => !t.archived).length}</span>
                    </h3>
                    <button
                      type="button"
                      className="lane-toggle"
                      aria-expanded={true}
                      aria-label={t('Collapse {category} tasks', { category: label })}
                      onClick={() => toggleLane(category)}
                    >
                      ‹
                    </button>
                  </div>
                  {group.length === 0 ? (
                    <p className="muted small">
                      {t('No {category} tasks.', { category: label.toLowerCase() })}
                    </p>
                  ) : (
                    <ul className="task-list">
                      {group.map((task) => (
                        <li
                          key={task.id}
                          className={`card clickable${task.archived ? ' archived' : ''}`}
                          data-testid="task-row"
                          onClick={(e) => isCardClick(e) && void taskLinks.open(task.id)}
                        >
                          {task.coverAttachmentId && (
                            <img
                              className="cover"
                              src={api.coverUrl(projectId, task.coverAttachmentId)}
                              alt=""
                              loading="lazy"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          )}
                          <div className="card-head">
                            <Link {...taskLinks.link(task.id)} className="task-title">
                              {task.title}
                            </Link>
                            <BreakdownTaskActions
                              task={task}
                              board={canWork && !itemArchived ? board : null}
                              inScope={!!activeBoard}
                              canPlaceOutside={canPlaceOutside}
                              canComplete={canComplete && !itemArchived}
                              userId={me.id}
                              onOpen={() => void taskLinks.open(task.id)}
                              act={act}
                              error={error}
                            />
                          </div>
                          <div className="task-details">
                            <TaskFlags task={task} />
                            <ChecklistProgress checklist={task.checklist} />
                            {task.pendingRequest &&
                              !task.archived &&
                              !task.completed &&
                              !task.placement && (
                                <span className="badge neutral">{t('Placement requested')}</span>
                              )}
                          </div>
                          <LabelChips labels={task.labels} />
                          <div className="card-bottom card-meta">
                            <CardStatus task={task} activeBoardId={activeBoard?.id ?? null} />
                            <AssigneePicker
                              showName
                              assignee={task.assignee}
                              people={people}
                              taskTitle={task.title}
                              onAssign={
                                canWork && !task.archived && !itemArchived
                                  ? (assigneeId) =>
                                      act(
                                        () =>
                                          api.updateTask(projectId, task.id, {
                                            version: task.version,
                                            assigneeId,
                                          }),
                                        'Could not assign the task',
                                      )
                                  : undefined
                              }
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {canWork && !itemArchived && (
                    <QuickAdd
                      scope={'new-task:' + itemId + ':' + category}
                      taskCategory={category}
                      label={t('Add {category} task', { category: label })}
                      field={t('New {category} task', { category: label })}
                      placeholder={t('What needs to be done?')}
                      onAdd={(title) => add(category, title)}
                    />
                  )}
                </>
              )}
            </section>
          );
        })}
      </div>
      {archivedCount > 0 && (
        <button type="button" className="link" onClick={() => setShowArchived((v) => !v)}>
          {showArchived
            ? t('Hide deleted tasks')
            : t('Show {count} {tasks}', {
                count: archivedCount,
                tasks: tp(archivedCount, 'deleted task'),
              })}
        </button>
      )}
    </div>
  );
}

function BreakdownTaskActions({
  task,
  board,
  inScope,
  canPlaceOutside,
  canComplete,
  userId,
  onOpen,
  act,
  error,
}: {
  task: Task;
  board: BoardTarget | null;
  inScope: boolean;
  canPlaceOutside: boolean;
  canComplete: boolean;
  userId: string;
  onOpen: () => void;
  act: (action: () => Promise<unknown>, failure: string) => Promise<boolean>;
  error: string | null;
}) {
  const menu = useRef<ActionMenuHandle>(null);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<{ boardId: string; reason: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const { projectId, placement, pendingRequest } = task;
  const available = !task.archived && !task.completed && !placement;
  const target = available ? board : null;
  const direct = inScope || canPlaceOutside;
  // A live update can change the scope or replace the board while the user is typing.
  const asking = target && !direct && !pendingRequest && request?.boardId === target.id;

  async function run(action: () => Promise<unknown>, failure: string) {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      if (await act(action, failure)) menu.current?.close();
      else setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  const alert = failed && error && (
    <p className="error" role="alert">
      {error}
    </p>
  );
  return (
    <ActionMenu
      ref={menu}
      label={t('{title} actions', { title: task.title })}
      popoverClassName={`options-popover board-actions breakdown-task-menu ${asking ? 'request-form' : 'menu'}`}
      onOpen={() => {
        setOpen(true);
        setFailed(false);
      }}
      onClose={() => {
        setOpen(false);
        setRequest(null);
      }}
    >
      {open && (
        <>
          <BoardActionHeader
            icon={asking ? 'send' : task.category}
            title={asking ? t('Out-of-scope work') : t('Task actions')}
          >
            <span className="task-name">{task.title}</span>
          </BoardActionHeader>
          {asking && target && request ? (
            <form
              aria-label={t('Request placement of {title}', { title: task.title })}
              aria-busy={saving}
              onSubmit={(event) => {
                event.preventDefault();
                void run(
                  () =>
                    api.createRequest(projectId, target.id, {
                      taskId: task.id,
                      reason: request.reason.trim(),
                    }),
                  'Could not send the request',
                );
              }}
            >
              <div className="actions-body">
                <div className="why">
                  {t(
                    'Ask the Game Director to add this task to “{board}” outside the current scope.',
                    { board: target.name },
                  )}
                </div>
                <label>
                  <span className="reason-label">
                    {t('Reason')} <span>{t('(optional)')}</span>
                  </span>
                  <textarea
                    autoFocus
                    aria-label={t('Reason')}
                    maxLength={5000}
                    disabled={saving}
                    value={request.reason}
                    onChange={(e) => setRequest({ ...request, reason: e.target.value })}
                  />
                </label>
                {alert}
              </div>
              <div className="action-foot">
                <button type="button" data-close-menu>
                  {t('Cancel')}
                </button>
                <button type="submit" className="primary" disabled={saving}>
                  <CardIcon name="send" size={15} />
                  {t('Send request')}
                </button>
              </div>
            </form>
          ) : (
            <div className="actions-body" aria-busy={saving}>
              <BoardChoice
                icon="details"
                autoFocus
                label={t('Open details')}
                description={t('Description, checklist and comments.')}
                onClick={() => {
                  menu.current?.close();
                  onOpen();
                }}
              />
              {placement && !task.archived && (
                <BoardChoice
                  icon="board"
                  label={t('Open Workboard')}
                  description={`${placement.boardName} · ${placement.columnName}`}
                  onClick={() => {
                    menu.current?.close();
                    void navigate(`/projects/${projectId}/board/${placement.boardId}`);
                  }}
                />
              )}
              {target && direct && (
                <BoardChoice
                  icon="board"
                  showNext={false}
                  disabled={saving}
                  label={inScope ? t('Add to Workboard') : t('Place as exception')}
                  accessibleName={t('Add {title} to Workboard', { title: task.title })}
                  description={
                    inScope
                      ? t('Place this task on “{board}”.', { board: target.name })
                      : t('Add to “{board}” outside the current scope.', { board: target.name })
                  }
                  onClick={() =>
                    void run(
                      () => api.placeTask(projectId, target.id, task.id),
                      'Could not place the task',
                    )
                  }
                />
              )}
              {target && !direct && !pendingRequest && (
                <BoardChoice
                  icon="send"
                  disabled={saving}
                  label={t('Request out-of-scope work')}
                  accessibleName={t('Request placement of {title}', { title: task.title })}
                  description={t('The Game Director will review your request.')}
                  onClick={() => {
                    setFailed(false);
                    setRequest({ boardId: target.id, reason: '' });
                  }}
                />
              )}
              {target &&
                !direct &&
                pendingRequest?.requesterId === userId &&
                pendingRequest.boardId === target.id && (
                  <BoardChoice
                    icon="withdraw"
                    showNext={false}
                    disabled={saving}
                    label={t('Withdraw request')}
                    accessibleName={t('Withdraw request for {title}', { title: task.title })}
                    description={t('Awaiting the Game Director’s decision.')}
                    onClick={() =>
                      void run(
                        () => api.withdrawRequest(projectId, target.id, pendingRequest.id),
                        'Could not withdraw the request',
                      )
                    }
                  />
                )}
              {available && canComplete && (
                <BoardChoice
                  icon="complete"
                  showNext={false}
                  disabled={saving}
                  label={t('Mark complete')}
                  accessibleName={t('Mark {title} complete', { title: task.title })}
                  description={t('Finish this task outside the Workboard.')}
                  onClick={() =>
                    void run(
                      () => api.completeTask(projectId, task.id),
                      'Could not complete the task',
                    )
                  }
                />
              )}
              {alert}
            </div>
          )}
        </>
      )}
    </ActionMenu>
  );
}
