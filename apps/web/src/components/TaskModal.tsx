import { useLatestRequest } from '../useLatestRequest.ts';
import type { TaskDetail, UpdateTaskInput } from '@gameweld/domain';
import { CATEGORY_LABELS, STATE_LABELS, TASK_CATEGORY_LABELS } from '@gameweld/domain';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type SubmitEvent,
} from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../api.ts';
import { assignable } from '../assignees.ts';
import { formatDateTime, t } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { useProject } from '../pages/ProjectPage.tsx';
import type { TaskLinkState } from '../taskLinks.ts';
import { ResourcePanel } from './ResourcePanel.tsx';
import { RichText } from './RichText.tsx';
import { Attachments } from './Attachments.tsx';
import { Checklist } from './Checklist.tsx';
import { EditableText, EditableTitle } from './ClickToEdit.tsx';
import { ConnectionStatus } from './ConnectionStatus.tsx';
import { DraftStatus } from './DraftStatus.tsx';
import type { DraftHandle } from '../localDraft.ts';
import { DraftConflicts, useDraft } from './Draft.tsx';
import { Comments } from './Comments.tsx';
import { History } from './History.tsx';
import { LinksList } from './LinksList.tsx';
import { MentionTextarea } from './MentionTextarea.tsx';
import { DeleteTaskDialog } from './DeleteTaskDialog.tsx';
import { MoveTaskMenu } from './MoveTaskMenu.tsx';
import { AssigneePicker } from './AssigneePicker.tsx';
import { CardIcon } from './CardIcon.tsx';
import { TaskFlags } from './TaskBadges.tsx';
import { TaskCategoryPicker } from './TaskCategoryPicker.tsx';
import { TaskMeta } from './TaskMeta.tsx';
import { TaskStatus } from './TaskStatus.tsx';
import { WritingPrompt } from './WritingPrompt.tsx';

/** The task whose window is open, and the page showing under it. */
export interface OpenTask extends TaskLinkState {
  taskId: string;
}

/**
 * A task's address opened directly: from a bookmark, a new tab, or a link someone sent. There is
 * no page to show under the window, so this picks the task's own, the Workboard for a task that
 * is on one and its item's Breakdown otherwise, and opens the window over it.
 */
export function TaskHome() {
  const { project } = useProject();
  const { taskId } = useParams<{ taskId: string }>();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useErrorMessage();
  useEffect(() => {
    let current = true;
    api.task(project.id, taskId!).then(
      (task) => {
        if (!current) return;
        const home = task.placement ? 'board' : `breakdown/${task.item.id}`;
        const state: TaskLinkState = {
          background: { pathname: `/projects/${project.id}/${home}`, search: '', hash: '' },
          direct: true,
        };
        void navigate(pathname, { replace: true, state });
      },
      (e: unknown) => current && setError('Could not load the task', e),
    );
    return () => {
      current = false;
    };
  }, [project.id, taskId, pathname, navigate]);
  return error ? <p className="error">{error}</p> : <p>{t('Loading…')}</p>;
}

/**
 * The task's window: a modal dialog over the page the task was opened from. Closing it, by its
 * close button, Escape, or a click outside, returns to that page, which then reloads what the
 * window changed. Unsaved text is not thrown away without asking.
 */
export function TaskModal({ taskId, background, direct }: OpenTask) {
  const { project, notifyChanged, dataVersion } = useProject();
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const changed = useRef(false);
  const [taskDirty, setTaskDirty] = useState<DraftHandle | null>(null);
  const [checklistDirty, setChecklistDirty] = useState(false);
  const [commentDirty, setCommentDirty] = useState<DraftHandle | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const canWork = project.permissions['task.work'];
  const canDirect = project.permissions['backlog.manage'];
  const canComplete = project.permissions['task.complete'];
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [error, setError] = useErrorMessage();

  const startRequest = useLatestRequest();
  const reload = useCallback(async () => {
    const current = startRequest();
    try {
      const result = await api.task(project.id, taskId);
      if (!current()) return;
      setTask(result);
      setError(null);
    } catch (e) {
      if (!current()) return;
      setError('Could not load the task', e);
    }
  }, [project.id, taskId, startRequest]);

  useEffect(() => {
    void reload();
  }, [reload, dataVersion]);

  // A modal dialog keeps focus inside, makes the page under it inert, and sits above everything.
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    document.documentElement.classList.add('modal-open');
    return () => {
      document.documentElement.classList.remove('modal-open');
      element.close();
      // The page under the window was loaded before the window changed anything.
      if (changed.current) notifyChanged();
    };
  }, [notifyChanged]);

  /** Back to the page underneath: a step back when a link led here, otherwise straight to it. */
  const close = useCallback(() => {
    if (direct) void navigate(background, { replace: true });
    else void navigate(-1);
  }, [navigate, background, direct]);

  useEffect(() => {
    if (!commentDirty && !taskDirty && !checklistDirty) setDiscarding(false);
  }, [commentDirty, taskDirty, checklistDirty]);

  const discardNotice = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (discarding) discardNotice.current?.scrollIntoView({ block: 'center' });
  }, [discarding]);

  function requestClose() {
    if (taskDirty || commentDirty || checklistDirty) setDiscarding(true);
    else close();
  }

  /** Comments, attachments, and links save themselves; the page underneath shows some of them. */
  const reloadChanged = useCallback(async () => {
    changed.current = true;
    await reload();
  }, [reload]);

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setError(null);
    changed.current = true;
    try {
      await action();
      await reload();
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) await reload();
      setError('Something went wrong', e);
      return false;
    }
  }

  const editable = canWork && !(task?.archived ?? true);

  const complete = task && !task.completed && !task.archived && canComplete && (
    <button
      type="button"
      className="complete-task"
      aria-label={t('Mark complete')}
      title={
        task.placement
          ? t('Marks the task complete and moves its card to Done on {board}', {
              board: task.placement.boardName,
            })
          : t('Marks the task complete')
      }
      onClick={() => void run(() => api.completeTask(project.id, task.id))}
    >
      <CardIcon name="done" />
      <span className="mark-full">{t('Mark complete')}</span>
      <span className="mark-short">{t('Complete', undefined, 'action')}</span>
    </button>
  );
  const body = task && (
    <>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <TaskForm
        key={task.id}
        task={task}
        readOnly={!editable}
        members={assignable(project.members)}
        onSave={(input) =>
          run(() => api.updateTask(project.id, task.id, { version: task.version, ...input }))
        }
        onDirty={setTaskDirty}
        complete={complete}
        resources={
          <aside className="task-sheet task-resources" aria-label={t('Task resources')}>
            <h2>
              <CardIcon name="folder" size={17} />
              {t('Resources')}
            </h2>
            <ResourcePanel icon="attach" title="Attachments" count={task.attachments.length}>
              <Attachments
                owner={{ taskId: task.id }}
                ownerTitle={task.title}
                attachments={task.attachments}
                canWork={editable}
                coverId={task.coverAttachmentId}
                canPickCover={editable}
                onSetCover={(coverAttachmentId) =>
                  run(() =>
                    api.updateTask(project.id, task.id, {
                      version: task.version,
                      coverAttachmentId,
                    }),
                  )
                }
                onChanged={reloadChanged}
              />
            </ResourcePanel>

            <ResourcePanel icon="link" title="Links" count={task.links.length}>
              <LinksList
                owner="task"
                ownerTitle={task.title}
                links={task.links}
                canEdit={editable}
                onAdd={(url, label) =>
                  api.addTaskLink(project.id, task.id, { url, label }).then(reloadChanged)
                }
                onRemove={(linkId) =>
                  api.removeTaskLink(project.id, task.id, linkId).then(reloadChanged)
                }
              />
            </ResourcePanel>
          </aside>
        }
      >
        <Checklist
          items={task.checklistItems}
          canEdit={editable}
          onAdd={async (titles) => {
            // A pasted list can be partially saved before a later request fails.
            let added = false;
            try {
              for (const title of titles) {
                await api.addChecklistItem(project.id, task.id, title);
                added = true;
              }
            } finally {
              if (added) await reloadChanged();
            }
          }}
          onUpdate={(id, input) =>
            run(() => api.updateChecklistItem(project.id, task.id, id, input))
          }
          onDirty={setChecklistDirty}
          onRename={(id, title) =>
            api.updateChecklistItem(project.id, task.id, id, { title }).then(reloadChanged)
          }
          onRemove={(id) => api.removeChecklistItem(project.id, task.id, id).then(reloadChanged)}
        />
        <Comments
          owner={{ taskId: task.id }}
          ownerTitle={task.title}
          comments={task.comments}
          onDirty={setCommentDirty}
          canComment={canWork}
          onChanged={reloadChanged}
        />

        {project.permissions['project.history'] && (
          <History query={{ entityType: 'task', entityId: task.id }} />
        )}
      </TaskForm>

      {task.completed && canComplete && !task.archived && (
        <section className="panel" aria-labelledby="reopen-heading">
          <h2 id="reopen-heading">{t('Reopen')}</h2>
          <p className="muted">
            {t(
              'Reopening marks the task unfinished. If its backlog item is Ready for Review or accepted as Done, the item returns to Open and any acceptance is kept in history.',
            )}
          </p>
          <button type="button" onClick={() => void run(() => api.reopenTask(project.id, task.id))}>
            {t('Reopen task')}
          </button>
        </section>
      )}

      {canDirect && (
        <section className="task-sheet task-admin" aria-labelledby="task-admin-heading">
          <h2 id="task-admin-heading">
            <CardIcon name="priority" size={16} />
            {t('Game Director actions')}
          </h2>
          <MoveTaskMenu
            task={task}
            projectId={project.id}
            onMove={(itemId) =>
              run(() => api.updateTask(project.id, task.id, { version: task.version, itemId }))
            }
          />
          {task.archived ? (
            <>
              <p className="muted">
                {t(
                  'This task is deleted and excluded from its item’s completion check. Restoring an unfinished task adds it back to the active Workboard when its item is in scope.',
                )}
              </p>
              <div className="row">
                <button
                  type="button"
                  onClick={() =>
                    void run(() =>
                      api.updateTask(project.id, task.id, {
                        version: task.version,
                        archived: false,
                      }),
                    )
                  }
                >
                  <CardIcon name="reset" size={15} />
                  {t('Restore task')}
                </button>
              </div>
            </>
          ) : (
            <DeleteTaskDialog
              key={task.id}
              task={task}
              error={error}
              onDelete={async () => {
                const ok = await run(() =>
                  api.updateTask(project.id, task.id, { version: task.version, archived: true }),
                );
                if (ok) close();
                return ok;
              }}
            />
          )}
        </section>
      )}
    </>
  );

  return (
    <dialog
      ref={dialog}
      className="task-modal"
      aria-label={task ? t('Task: {title}', { title: task.title }) : t('Task')}
      data-testid="task-modal"
      // Escape asks to close, like the button, so it cannot throw unsaved text away either.
      onCancel={(e) => {
        e.preventDefault();
        requestClose();
      }}
      // The dialog element itself is only ever hit on its backdrop; its content covers the rest.
      onClick={(e) => e.target === e.currentTarget && requestClose()}
    >
      <article className="item-page task-page">
        <header className="task-modal-head">
          <p>
            {task && (
              <>
                <CardIcon name="parent" size={17} />
                <Link to={`/projects/${project.id}/breakdown/${task.item.id}`}>
                  {task.item.title}
                </Link>
                <span className="item-status">
                  <span className={`badge group-${task.item.category}`}>
                    {t(CATEGORY_LABELS[task.item.category])}
                  </span>
                  <span className={`badge group-${task.item.state}`}>
                    {t(STATE_LABELS[task.item.state])}
                  </span>
                </span>
              </>
            )}
          </p>
          {complete}
          <button
            type="button"
            className="quiet modal-close"
            aria-label={t('Close task')}
            title={t('Close')}
            onClick={requestClose}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
              <path
                d="m3.5 3.5 9 9m0-9-9 9"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>
        <ConnectionStatus inDialog />
        {discarding && (
          <div
            ref={discardNotice}
            className="task-discard"
            role="group"
            aria-label={t('Unsaved changes')}
          >
            <p>
              <CardIcon name="warning" size={17} />
              <strong>{t('Unsaved changes')}</strong>
            </p>
            {checklistDirty && <span>{t('Close without saving the checklist changes?')}</span>}
            {!checklistDirty && taskDirty?.saved !== false && commentDirty?.saved !== false && (
              <button type="button" className="primary" onClick={close}>
                {t('Keep draft and close')}
              </button>
            )}
            <button
              type="button"
              className="discard-button"
              onClick={() => {
                taskDirty?.discard();
                commentDirty?.discard();
                close();
              }}
            >
              {t('Discard and close')}
            </button>
            <button
              type="button"
              autoFocus
              onClick={() => {
                setDiscarding(false);
                if (checklistDirty)
                  dialog.current
                    ?.querySelector<HTMLTextAreaElement>('.checklist-entry:not([hidden]) textarea')
                    ?.focus();
              }}
            >
              {t('Keep editing')}
            </button>
          </div>
        )}
        {!task ? error ? <p className="error">{error}</p> : <p>{t('Loading…')}</p> : body}
      </article>
    </dialog>
  );
}

function TaskForm({
  task,
  readOnly,
  members,
  onSave,
  complete,
  resources,
  children,
  onDirty,
}: {
  task: TaskDetail;
  readOnly: boolean;
  members: { userId: string; displayName: string; avatarUrl: string | null }[];
  onSave: (input: Omit<UpdateTaskInput, 'version'>) => Promise<boolean>;
  complete: ReactNode;
  resources: ReactNode;
  children: ReactNode;
  /** Whether the title, description, or category differ from what is saved. */
  onDirty: (draft: DraftHandle | null) => void;
}) {
  const {
    values: { title, description, category },
    patch,
    dirty,
    change,
    conflicts,
    local,
    reset,
  } = useDraft(
    'task:' + task.id,
    readOnly,
    { title: task.title, description: task.description, category: task.category },
    { title: t('Title'), description: t('Description'), category: t('Category') },
  );
  const [assigneeId, setAssigneeId] = useState<string | null>(task.assignee?.id ?? null);
  const [saved, setSaved] = useState(false);
  // Which field the edit began in, and so which one gets the caret.
  const [editing, setEditing] = useState<false | 'title' | 'description'>(dirty ? 'title' : false);
  const startEditing = (field: 'title' | 'description') => {
    setSaved(false);
    setEditing(field);
  };
  const [saving, setSaving] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const member = members.find((m) => m.userId === assigneeId);
  const assignee = member
    ? { ...member, id: member.userId }
    : task.assignee?.id === assigneeId
      ? task.assignee
      : null;
  const [assigned, setAssigned] = useState<{ name: string | undefined } | null>(null);

  useEffect(() => setAssigneeId(task.assignee?.id ?? null), [task.assignee?.id]);

  useLayoutEffect(() => onDirty(dirty ? local : null), [dirty, local, onDirty]);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (readOnly || !dirty || conflicts.length || assigning || saving || !title.trim()) return;
    setSaving(true);
    const ok = await onSave(patch);
    setSaved(ok);
    if (ok) {
      reset();
      setEditing(false);
    }
    setSaving(false);
  }

  async function assign(next: string | null) {
    setAssigneeId(next);
    setAssigned(null);
    setAssigning(true);
    const ok = await onSave({ assigneeId: next });
    setAssigning(false);
    if (!ok) {
      setAssigneeId(task.assignee?.id ?? null);
      return;
    }
    const name = members.find((m) => m.userId === next)?.displayName;
    setAssigned({ name });
  }

  return (
    <div className="task-grid">
      <div className="task-main">
        <form className={`task-sheet task-copy hue-${category}`} id="task-editor" onSubmit={submit}>
          <div className="item-status">
            <span className="badge task-category">
              <CardIcon name={category} />
              {t(TASK_CATEGORY_LABELS[category])}
            </span>
            <TaskStatus task={task} />
            <TaskFlags task={task} />
            {task.completedAt && (
              <span className="muted">
                {t('completed {date}', { date: formatDateTime(task.completedAt) })}
              </span>
            )}
          </div>
          {((!readOnly && !editing) || complete) && (
            <div className="task-actions">
              {!readOnly && !editing && (
                <button
                  type="button"
                  className="quiet"
                  aria-label={t('Edit task')}
                  onClick={() => startEditing('title')}
                >
                  <CardIcon name="edit" />
                  {t('Edit')}
                </button>
              )}
              {complete}
            </div>
          )}
          {editing && (
            <WritingPrompt id="task-description">
              {t('What is the desired result, and how could someone check it?')}
            </WritingPrompt>
          )}
          <div className="task-text">
            {editing ? (
              <div className="form">
                <label>
                  {t('Title')}
                  <input
                    value={title}
                    onChange={(e) => change('title', e.target.value)}
                    readOnly={readOnly || saving}
                    required
                    maxLength={500}
                    autoFocus={editing === 'title'}
                  />
                </label>
                <label>
                  {t('Description')}
                  <MentionTextarea
                    value={description}
                    onChange={(value) => change('description', value)}
                    readOnly={readOnly || saving}
                    autoFocus={editing === 'description'}
                    // The caret goes to the end of what is there, ready to go on writing.
                    onFocus={(e) =>
                      e.currentTarget.setSelectionRange(description.length, description.length)
                    }
                    rows={8}
                    placeholder={t('Free-form notes, links to references, anything useful.')}
                  />
                </label>
              </div>
            ) : (
              <>
                <h1>
                  {readOnly ? (
                    task.title
                  ) : (
                    <EditableTitle
                      label={t('Click to edit the title')}
                      onEdit={() => startEditing('title')}
                    >
                      {task.title}
                    </EditableTitle>
                  )}
                </h1>
                {readOnly ? (
                  task.description ? (
                    <RichText text={task.description} className="description-text" />
                  ) : (
                    <p className="description-text">{t('No description yet.')}</p>
                  )
                ) : (
                  <EditableText
                    label={t('Click to edit the description')}
                    onEdit={() => startEditing('description')}
                  >
                    {task.description ? (
                      <RichText text={task.description} className="description-text" />
                    ) : (
                      <p className="description-text">
                        {t('No description yet. Click to add one.')}
                      </p>
                    )}
                  </EditableText>
                )}
              </>
            )}
            {dirty && !readOnly && <DraftStatus draft={local} />}
            <DraftConflicts conflicts={conflicts} />
            {!readOnly && (editing || dirty) && (
              <div className="row editor-actions">
                <button
                  type="submit"
                  className="primary"
                  disabled={
                    !dirty || conflicts.length > 0 || title.trim() === '' || assigning || saving
                  }
                >
                  {t('Save')}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    reset();
                    setEditing(false);
                  }}
                >
                  {t('Cancel')}
                </button>
              </div>
            )}
            {saved && !dirty && (
              <span className="ok" role="status">
                {t('Saved.')}
              </span>
            )}
          </div>
        </form>
        {children}
      </div>
      <div className="task-side">
        <section className="task-sheet task-fields" aria-labelledby="properties-heading">
          <h2 id="properties-heading">
            <CardIcon name="tune" size={17} />
            {t('Properties')}
          </h2>
          <div className="form task-properties">
            <TaskCategoryPicker
              title={title.trim() || task.title}
              value={category}
              placed={task.placement !== null}
              disabled={readOnly || saving}
              onChange={(next) => change('category', next)}
            />
            <div className="assignee-property">
              <span className="field-label">{t('Assignee')}</span>
              <AssigneePicker
                field
                taskTitle={task.title}
                people={members}
                assignee={assignee}
                onAssign={readOnly ? undefined : assign}
                disabled={assigning || saving}
              />
              {assigning ? (
                <span className="hint">{t('Saving…')}</span>
              ) : (
                assigned && (
                  <span className="hint ok" role="status">
                    {assigned.name
                      ? t('Assigned to {name}.', { name: assigned.name })
                      : t('Unassigned.')}
                  </span>
                )
              )}
            </div>
          </div>
          <div className="form task-meta">
            <TaskMeta task={task} readOnly={readOnly} onPatch={onSave} />
          </div>
        </section>
        {resources}
      </div>
    </div>
  );
}
