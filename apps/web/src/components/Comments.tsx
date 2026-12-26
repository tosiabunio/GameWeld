import type { Comment } from '@gameweld/domain';
import {
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type SubmitEvent,
} from 'react';
import { DraftStatus } from './DraftStatus.tsx';
import { useDraftSlot, useLocalSave, type DraftHandle } from '../localDraft.ts';
import { api } from '../api.ts';
import { ConfirmationDialog } from './ConfirmationDialog.tsx';
import { CardIcon } from './CardIcon.tsx';
import { Avatar } from './Brand.tsx';
import { formatDate, LocaleContext, t } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { MentionTextarea } from './MentionTextarea.tsx';
import { RichText } from './RichText.tsx';
import { useProject } from '../pages/ProjectPage.tsx';
import { useCurrentUser } from '../session.tsx';

const COMMENT_LIMIT = 20_000;

// Closing inline suggestions on blur would move the button before the click.
function keepButtonInPlace(event: MouseEvent<HTMLButtonElement>) {
  if (event.currentTarget.form?.querySelector('[role="listbox"]')) event.preventDefault();
}

/** Comment list with add, edit (author), and delete (author or Director). Rejection notes are read-only. */
export function Comments({
  owner,
  ownerTitle,
  comments,
  canComment,
  onChanged,
  onDirty,
}: {
  owner: { itemId: string } | { taskId: string };
  ownerTitle: string;
  comments: Comment[];
  canComment: boolean;
  onChanged: () => Promise<void>;
  onDirty?: (draft: DraftHandle | null) => void;
}) {
  const { project } = useProject();
  const me = useCurrentUser();
  const { lang } = useContext(LocaleContext);
  const canDirect = project.permissions['backlog.manage'];
  const taskComment = 'taskId' in owner;
  const headingId = taskComment ? 'task-comments-heading' : 'item-comments-heading';
  const scope = taskComment ? 'task:' + owner.taskId : 'item:' + owner.itemId;
  const slot = useDraftSlot('comments:' + scope, canComment);
  type Edit = { id: string; body: string; base: string };
  const initial = slot.initial as { draft?: unknown; editing?: Edit } | null;
  const [draft, setDraft] = useState(typeof initial?.draft === 'string' ? initial.draft : '');
  const [editing, setEditing] = useState<Edit | null>(() => {
    const edit = initial?.editing;
    if (!edit || typeof edit.body !== 'string' || typeof edit.base !== 'string') return null;
    return comments.some(
      (c) =>
        c.kind === 'comment' && c.author.id === me.id && c.id === edit.id && c.body !== edit.body,
    )
      ? edit
      : null;
  });
  const [error, setError] = useErrorMessage();
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const selected = deleteId && comments.find((c) => c.id === deleteId && canDelete(c));

  function canDelete(comment: Comment) {
    return comment.kind === 'comment' && (comment.author.id === me.id || canDirect);
  }

  const adding = useRef(false);
  const [pending, setPending] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const editBody = editing?.body.trim() ?? '';
  const editTooLong = editBody.length > COMMENT_LIMIT;
  const canSaveEdit = !savingEdit && !!editBody && !editTooLong && editBody !== editing?.base;
  const changed = editing && editing.body !== editing.base ? editing : null;
  const payload = useMemo(
    () => (draft.trim() || changed ? { draft, editing: changed } : null),
    [draft, changed],
  );
  const local = useLocalSave(slot, payload);
  const length = draft.trim().length;
  const showDraft = canComment && length > 0;
  const tooLong = length > COMMENT_LIMIT;
  useLayoutEffect(() => onDirty?.(payload ? local : null), [payload, local, onDirty]);

  async function add() {
    if (adding.current || !length || tooLong) return;
    adding.current = true;
    setPending(true);
    setError(null);
    try {
      await api.addComment(project.id, owner, draft.trim());
      // A successful POST is final even when refreshing the list fails.
      setDraft((current) => (current === draft ? '' : current));
      await onChanged();
    } catch (e) {
      setError('Something went wrong', e);
    } finally {
      adding.current = false;
      setPending(false);
    }
  }

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      await onChanged();
      return true;
    } catch (e) {
      setError('Something went wrong', e);
      return false;
    }
  }

  return (
    <section
      className="task-sheet task-discussion"
      aria-labelledby={headingId}
      data-testid="comments-block"
    >
      <h2 id={headingId}>
        <CardIcon name="chat" size={17} />
        {t('Comments')}
        <span className="task-count">{comments.length}</span>
      </h2>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {comments.length === 0 ? (
        <p className="muted small">{t('No comments yet.')}</p>
      ) : (
        <ul className="comments" data-testid="comments">
          {comments.map((c) => (
            <li key={c.id} className={c.kind === 'rejection' ? 'rejection' : ''}>
              <div className="muted small row between">
                <span>
                  {c.kind === 'rejection' && <span className="badge warn">{t('Rejected')}</span>}{' '}
                  <Avatar
                    name={c.author.displayName}
                    size={26}
                    url={project.members.find((m) => m.userId === c.author.id)?.avatarUrl ?? null}
                  />
                  <strong>{c.author.displayName}</strong>
                  <CommentDate createdAt={c.createdAt} />
                  {c.updatedAt !== c.createdAt && ` · ${t('edited')}`}
                </span>
                {c.kind === 'comment' && editing?.id !== c.id && (
                  <span className="row">
                    {c.author.id === me.id && (
                      <button
                        type="button"
                        className="link"
                        disabled={!!changed}
                        onClick={() => setEditing({ id: c.id, body: c.body, base: c.body })}
                        aria-label={t('Edit comment')}
                      >
                        {t('Edit')}
                      </button>
                    )}
                    {canDelete(c) && (
                      <button
                        type="button"
                        className="link delete-comment"
                        aria-haspopup="dialog"
                        onClick={() => {
                          setError(null);
                          setDeleteId(c.id);
                        }}
                        aria-label={t('Delete comment')}
                      >
                        {t('Delete')}
                      </button>
                    )}
                  </span>
                )}
              </div>
              {editing?.id === c.id ? (
                <form
                  className="form comment-composer edit-composer"
                  aria-label={t('Edit comment')}
                  onSubmit={(e: SubmitEvent) => {
                    e.preventDefault();
                    if (!canSaveEdit || editing.base !== c.body) return;
                    setSavingEdit(true);
                    void run(() => api.updateComment(project.id, c.id, { body: editBody })).then(
                      (ok) => {
                        if (ok) setEditing(null);
                        setSavingEdit(false);
                      },
                    );
                  }}
                >
                  <div className="composer-title">
                    <CardIcon name="edit" size={15} />
                    <strong>{t('Edit comment', undefined, 'heading')}</strong>
                    <span className="composer-limit">
                      {editBody.length} / {COMMENT_LIMIT.toLocaleString(lang)}
                    </span>
                  </div>
                  <MentionTextarea
                    composer
                    disabled={savingEdit}
                    aria-invalid={editTooLong || undefined}
                    value={editing.body}
                    onChange={(body) => setEditing({ ...editing, body })}
                    rows={3}
                    aria-label={t('Comment text')}
                    autoFocus
                  />
                  {editTooLong && (
                    <p className="error" role="alert">
                      {t('Shorten the comment to 20,000 characters or fewer.')}
                    </p>
                  )}
                  {editing.base !== c.body && !savingEdit && (
                    <div className="draft-conflict" role="alert">
                      <strong>
                        <CardIcon name="warning" size={15} />
                        {t('Another version was saved while you were editing.')}
                      </strong>
                      <blockquote>{c.body}</blockquote>
                      <div className="edit-options">
                        <button
                          type="button"
                          onMouseDown={keepButtonInPlace}
                          onClick={() => setEditing({ ...editing, base: c.body })}
                        >
                          {t('Keep my draft')}
                        </button>
                        <button
                          type="button"
                          onMouseDown={keepButtonInPlace}
                          onClick={() => setEditing(null)}
                        >
                          {t('Use saved version')}
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="composer-footer">
                    {changed && <DraftStatus draft={local} variant="comment" />}
                    <div className="edit-actions">
                      <button
                        type="button"
                        disabled={savingEdit}
                        onMouseDown={keepButtonInPlace}
                        onClick={() => setEditing(null)}
                      >
                        {t('Cancel')}
                      </button>
                      <button
                        type="submit"
                        className="primary"
                        onMouseDown={keepButtonInPlace}
                        disabled={!canSaveEdit || editing.base !== c.body}
                      >
                        <CardIcon name="done" size={15} />
                        {t('Save changes')}
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <RichText text={c.body} />
              )}
            </li>
          ))}
        </ul>
      )}
      {canComment && (
        <form
          className="form comment-composer"
          aria-label={t('Add comment')}
          onSubmit={(e: SubmitEvent) => {
            e.preventDefault();
            void add();
          }}
        >
          <div className="composer-title">
            <Avatar name={me.displayName} url={me.avatarUrl} size={25} />
            <strong>{t('Your comment')}</strong>
            <span className="composer-limit">
              {length} / {COMMENT_LIMIT.toLocaleString(lang)}
            </span>
          </div>
          <MentionTextarea
            aria-label={t('Comment')}
            aria-invalid={tooLong || undefined}
            composer
            value={draft}
            onChange={setDraft}
            rows={2}
            placeholder={t('Write a comment…')}
          />
          {tooLong && (
            <p className="error" role="alert">
              {t('Shorten the comment to 20,000 characters or fewer.')}
            </p>
          )}
          <div className="composer-footer">
            {showDraft && <DraftStatus draft={local} variant="comment" />}
            <button
              type="submit"
              className="primary"
              disabled={pending || !length || tooLong}
              onMouseDown={keepButtonInPlace}
            >
              <CardIcon name="send" size={15} />
              {t('Add comment')}
            </button>
          </div>
        </form>
      )}
      {selected && (
        <DeleteCommentDialog
          comment={selected}
          subject={`${taskComment ? t('Task') : t('Backlog')} · ${ownerTitle}`}
          onDismiss={() => setDeleteId(null)}
          onDeleted={() => {
            setDeleteId(null);
            // Deletion succeeded even if reloading the discussion fails.
            void onChanged().catch((e) => setError('Could not refresh the comments', e));
          }}
        />
      )}
    </section>
  );
}

function CommentDate({ createdAt }: { createdAt: string }) {
  return (
    <time dateTime={createdAt}>
      {formatDate(createdAt, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })}
    </time>
  );
}

function DeleteCommentDialog({
  comment,
  subject,
  onDismiss,
  onDeleted,
}: {
  comment: Comment;
  subject: string;
  onDismiss: () => void;
  onDeleted: () => void;
}) {
  const { project } = useProject();
  const me = useCurrentUser();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useErrorMessage();

  async function confirm() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.deleteComment(project.id, comment.id);
    } catch (e) {
      setError('Couldn’t delete this comment. Please try again.', e);
      setSaving(false);
      return;
    }
    onDeleted();
  }

  return (
    <ConfirmationDialog
      className="comment-delete-dialog resource-delete-dialog deletion"
      title={t('Delete comment?')}
      icon="trash"
      subject={subject}
      label={t('Delete comment')}
      saving={saving}
      onDismiss={onDismiss}
      action={
        <button type="button" className="primary" disabled={saving} onClick={() => void confirm()}>
          <CardIcon name="trash" size={15} />
          {saving ? t('Deleting…') : t('Delete comment')}
        </button>
      }
    >
      <div className="delete-quote">
        <div className="delete-author">
          <Avatar
            name={comment.author.displayName}
            size={26}
            url={project.members.find((m) => m.userId === comment.author.id)?.avatarUrl ?? null}
          />
          <strong>{comment.author.displayName}</strong>
          <CommentDate createdAt={comment.createdAt} />
        </div>
        <div className="delete-excerpt">
          <RichText text={comment.body} />
        </div>
      </div>
      <div className="delete-caution">
        <CardIcon name="warning" size={16} />
        <span>
          {comment.author.id !== me.id && (
            <strong>{t('You’re deleting someone else’s comment.')}</strong>
          )}
          {t('This cannot be undone.')}
        </span>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </ConfirmationDialog>
  );
}
