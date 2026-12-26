import { CardIcon } from '../components/CardIcon.tsx';
import { useDraftGuard } from '../useDraftGuard.ts';
import { useLatestRequest } from '../useLatestRequest.ts';
import type { BacklogItemDetail } from '@gameweld/domain';
import { CATEGORY_LABELS, STATE_LABELS } from '@gameweld/domain';
import { useCallback, useEffect, useRef, useState, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../api.ts';
import { assignable } from '../assignees.ts';
import { Comments } from '../components/Comments.tsx';
import { useBreakdownTasks } from '../useBreakdownTasks.ts';
import { ArchiveItemDialog } from '../components/ArchiveItemDialog.tsx';
import { Breakdown } from '../components/Breakdown.tsx';
import { EditableText, EditableTitle } from '../components/ClickToEdit.tsx';
import { DraftStatus } from '../components/DraftStatus.tsx';
import { DraftConflicts, useDraft } from '../components/Draft.tsx';
import { MentionTextarea } from '../components/MentionTextarea.tsx';
import { RichText } from '../components/RichText.tsx';
import { ReviewPanel } from '../components/ReviewPanel.tsx';
import { ResourcePanel } from '../components/ResourcePanel.tsx';
import { Attachments } from '../components/Attachments.tsx';
import { Dependencies, type DependencyOptions } from '../components/Dependencies.tsx';
import { History } from '../components/History.tsx';
import { LinksList } from '../components/LinksList.tsx';
import { WritingPrompt } from '../components/WritingPrompt.tsx';
import { t } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { useProject } from './ProjectPage.tsx';

export function ItemBreakdown({
  itemId,
  backlog,
  onChanged,
}: {
  itemId: string;
  backlog: DependencyOptions;
  onChanged: () => Promise<void>;
}) {
  const { project, dataVersion } = useProject();
  const navigate = useNavigate();
  const taskList = useBreakdownTasks(project.id, itemId);
  const tasksHeading = useRef<HTMLHeadingElement>(null);
  const [archiving, setArchiving] = useState(false);
  const canManage = project.permissions['backlog.manage'];
  const [item, setItem] = useState<BacklogItemDetail | null>(null);
  const [error, setError] = useErrorMessage();

  const startRequest = useLatestRequest();
  const reload = useCallback(async () => {
    const current = startRequest();
    try {
      const result = await api.item(project.id, itemId);
      if (!current()) return;
      setItem(result);
      setError(null);
    } catch (e) {
      if (!current()) return;
      setError('Could not load the item', e);
    }
  }, [project.id, itemId, startRequest]);

  const changed = useCallback(async () => {
    await reload();
    await onChanged();
  }, [reload, onChanged]);

  // A task's window, open over this page, may have finished the item's last task or renamed it
  // in the list beside it.
  useEffect(() => {
    void reload();
  }, [reload, dataVersion]);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      await changed();
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) await reload();
      setError('Something went wrong', e);
      return false;
    }
  }

  if (error && !item) return <p className="error">{error}</p>;
  if (!item) return <p>{t('Loading…')}</p>;
  const { completed, total } = item.taskCounts;
  const canComment = project.permissions['task.work'];

  return (
    <article className="item-page">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className={`item-summary group-${item.category}`}>
        <div className="summary-copy">
          <ItemForm
            key={item.id}
            item={item}
            readOnly={!canManage}
            onSave={(input) =>
              run(() => api.updateItem(project.id, item.id, { version: item.version, ...input }))
            }
          />
        </div>
        {total > 0 && (
          <div className="item-metric">
            <strong>{t('Completed tasks')}</strong>
            <span className="item-count">
              {completed === total ? 100 : Math.min(99, Math.round((completed / total) * 100))}%
            </span>
            <progress aria-hidden="true" max={total} value={completed} />
            <small>{t('{completed}/{total} tasks complete', { completed, total })}</small>
          </div>
        )}
      </div>
      <ReviewPanel key={item.id} item={item} onChanged={changed} />

      <section className="breakdown-tasks" aria-labelledby="tasks-heading">
        <div className="breakdown-heading">
          <h2 id="tasks-heading" ref={tasksHeading} tabIndex={-1}>
            <CardIcon name="checklist" size={18} />
            {t('Tasks')}
            <span className="item-count">{total}</span>
          </h2>
          <details>
            <summary>{t('How are tasks grouped?')}</summary>
            <p>
              {t(
                'Grouped by nature; any combination is fine and no category is required. While the item is on the Workboard, new tasks go straight to its To Do columns.',
              )}
            </p>
          </details>
        </div>
        <Breakdown
          projectId={project.id}
          people={assignable(project.members)}
          itemId={item.id}
          canWork={project.permissions['task.work']}
          canPlaceOutside={project.permissions['out_of_scope.approve']}
          activeBoard={item.activeBoard}
          taskList={taskList}
          itemArchived={item.archived}
          onChanged={changed}
        />
      </section>

      <div className="detail-bottom">
        <div>
          {(canComment ||
            item.comments.length > 0 ||
            item.state !== 'open' ||
            item.acceptanceHistory.length > 0) && (
            <Comments
              key={item.id}
              owner={{ itemId: item.id }}
              ownerTitle={item.title}
              comments={item.comments}
              canComment={canComment}
              onChanged={changed}
            />
          )}
          {project.permissions['project.history'] && (
            <History query={{ entityType: 'backlog_item', entityId: item.id }} />
          )}
          {canManage &&
            (item.archived ? (
              <details className="panel resource-disclosure">
                <summary>
                  <CardIcon name="reset" size={16} />
                  {t('Restore item')}
                  <CardIcon name="down" />
                </summary>
                <h2 id="archive-item-heading">{t('Archived item')}</h2>
                <p className="muted">
                  {t('This item is hidden from the Backlog. Restore it to plan it again.')}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    void run(() =>
                      api.updateItem(project.id, item.id, {
                        version: item.version,
                        archived: false,
                      }),
                    )
                  }
                >
                  {t('Restore item')}
                </button>
              </details>
            ) : (
              <>
                <button
                  type="button"
                  className="panel resource-disclosure archive-item-trigger"
                  aria-haspopup="dialog"
                  onClick={() => setArchiving(true)}
                >
                  <CardIcon name="archive" size={16} />
                  {t('Archive item')}
                  <CardIcon name="next" />
                </button>
                {archiving && (
                  <ArchiveItemDialog
                    item={item}
                    taskList={taskList}
                    error={error}
                    onDismiss={() => setArchiving(false)}
                    onShowTasks={() => {
                      setArchiving(false);
                      requestAnimationFrame(() => {
                        tasksHeading.current?.focus({ preventScroll: true });
                        tasksHeading.current?.scrollIntoView({ block: 'center' });
                      });
                    }}
                    onArchive={async () => {
                      const ok = await run(() =>
                        api.updateItem(project.id, item.id, {
                          version: item.version,
                          archived: true,
                        }),
                      );
                      if (ok) {
                        setArchiving(false);
                        void navigate(`/projects/${project.id}/backlog`);
                      }
                      return ok;
                    }}
                  />
                )}
              </>
            ))}
        </div>
        <aside className="task-sheet task-resources" aria-label={t('Item resources')}>
          <h2>
            <CardIcon name="folder" size={17} />
            {t('Resources')}
          </h2>
          <ResourcePanel icon="link" title="Links" count={item.links.length}>
            <LinksList
              owner="item"
              ownerTitle={item.title}
              links={item.links}
              canEdit={canManage}
              onAdd={(url, label) => api.addLink(project.id, item.id, { url, label }).then(changed)}
              onRemove={(linkId) => api.removeLink(project.id, item.id, linkId).then(changed)}
            />
          </ResourcePanel>

          <ResourcePanel icon="attach" title="Attachments" count={item.attachments.length}>
            <Attachments
              owner={{ itemId: item.id }}
              ownerTitle={item.title}
              attachments={item.attachments}
              canWork={project.permissions['task.work'] && !item.archived}
              coverId={item.coverAttachmentId}
              canPickCover={project.permissions['backlog.manage'] && !item.archived}
              onSetCover={(coverAttachmentId) =>
                run(() =>
                  api.updateItem(project.id, item.id, { version: item.version, coverAttachmentId }),
                )
              }
              onChanged={changed}
            />
          </ResourcePanel>

          <ResourcePanel
            icon="dependency"
            title="Dependencies"
            count={item.dependsOn.length + item.dependents.length}
          >
            <Dependencies item={item} backlog={backlog} onChanged={changed} />
          </ResourcePanel>
        </aside>
      </div>
    </article>
  );
}

function ItemStatus({
  item,
  onEdit,
}: {
  item: BacklogItemDetail;
  onEdit?: (() => void) | undefined;
}) {
  return (
    <div className="item-status">
      <span className={`badge group-${item.category}`}>
        <CardIcon name="priority" size={13} />
        {t(CATEGORY_LABELS[item.category])}
      </span>
      <span className={`badge group-${item.state}`}>{t(STATE_LABELS[item.state])}</span>
      {item.activeBoard && (
        <span className="badge board-badge">
          <CardIcon name="board" />
          {t('On {name}', { name: item.activeBoard.name })}
        </span>
      )}
      {item.archived && <span className="badge warn">{t('Archived')}</span>}
      {onEdit && (
        <button type="button" className="quiet" aria-label={t('Edit item')} onClick={onEdit}>
          <CardIcon name="edit" />
          {t('Edit')}
        </button>
      )}
    </div>
  );
}

function ItemForm({
  item,
  readOnly,
  onSave,
}: {
  item: BacklogItemDetail;
  readOnly: boolean;
  onSave: (input: { title?: string; description?: string }) => Promise<boolean>;
}) {
  const {
    values: { title, description },
    dirty,
    patch,
    change,
    conflicts,
    local,
    reset,
  } = useDraft(
    'item:' + item.id,
    readOnly,
    { title: item.title, description: item.description },
    { title: t('Title'), description: t('Description') },
  );
  useDraftGuard(dirty, local.discard);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  // Which field the edit began in, and so which one gets the caret.
  const [editing, setEditing] = useState<false | 'title' | 'description'>(dirty ? 'title' : false);
  const startEditing = (field: 'title' | 'description') => {
    setSaved(false);
    setEditing(field);
  };

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (readOnly || !dirty || conflicts.length || saving || !title.trim()) return;
    setSaving(true);
    const ok = await onSave(patch);
    setSaving(false);
    setSaved(ok);
    if (ok) {
      reset();
      setEditing(false);
    }
  }

  if (!editing)
    return (
      <div className="item-intro">
        <ItemStatus item={item} onEdit={readOnly ? undefined : () => startEditing('title')} />
        <h1>
          {readOnly ? (
            item.title
          ) : (
            <EditableTitle
              label={t('Click to edit the title')}
              onEdit={() => startEditing('title')}
            >
              {item.title}
            </EditableTitle>
          )}
        </h1>
        {readOnly ? (
          item.description ? (
            <RichText text={item.description} className="description-text" />
          ) : (
            <p className="description-text">{t('No description yet.')}</p>
          )
        ) : (
          <EditableText
            label={t('Click to edit the description')}
            onEdit={() => startEditing('description')}
          >
            {item.description ? (
              <RichText text={item.description} className="description-text" />
            ) : (
              <p className="description-text">{t('No description yet. Click to add one.')}</p>
            )}
          </EditableText>
        )}
        {saved && (
          <span className="ok" role="status">
            {t('Saved.')}
          </span>
        )}
      </div>
    );

  return (
    <form className="form item-edit" onSubmit={submit}>
      <ItemStatus item={item} />
      <WritingPrompt id="item-description">
        {t('What should players experience? How will the team know this is ready?')}
      </WritingPrompt>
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
          onFocus={(e) => e.currentTarget.setSelectionRange(description.length, description.length)}
          rows={8}
          placeholder={
            readOnly
              ? t('No description.')
              : t(
                  'Free-form. Describe the intended result however suits the team; nothing here is required.',
                )
          }
        />
      </label>
      {dirty && !readOnly && <DraftStatus draft={local} />}
      <DraftConflicts conflicts={conflicts} />
      {!readOnly && (
        <div className="row">
          <button
            type="submit"
            className="primary"
            disabled={!dirty || conflicts.length > 0 || saving || title.trim() === ''}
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
    </form>
  );
}
