import type { Comment } from '@gameweld/domain';
import { useLayoutEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import { DraftStatus } from './DraftStatus.tsx';
import { useDraftSlot, useLocalSave, type DraftHandle } from '../localDraft.ts';
import { api } from '../api.ts';
import { formatDateTime, t } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { MentionTextarea } from './MentionTextarea.tsx';
import { RichText } from './RichText.tsx';
import { useProject } from '../pages/ProjectPage.tsx';
import { useCurrentUser } from '../session.tsx';

/** Comment list with add, edit (author), and delete (author or Director). Rejection notes are read-only. */
export function Comments({
  owner,
  comments,
  canComment,
  onChanged,
  onDirty,
}: {
  owner: { itemId: string } | { taskId: string };
  comments: Comment[];
  canComment: boolean;
  onChanged: () => Promise<void>;
  onDirty?: (draft: DraftHandle | null) => void;
}) {
  const { project } = useProject();
  const me = useCurrentUser();
  const canDirect = project.permissions['backlog.manage'];
  const scope = 'taskId' in owner ? 'task:' + owner.taskId : 'item:' + owner.itemId;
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

  const adding = useRef(false);
  const [pending, setPending] = useState(false);
  const changed = editing && editing.body !== editing.base ? editing : null;
  const payload = useMemo(
    () => (draft.trim() || changed ? { draft, editing: changed } : null),
    [draft, changed],
  );
  const local = useLocalSave(slot, payload);
  useLayoutEffect(() => onDirty?.(payload ? local : null), [payload, local, onDirty]);

  async function add() {
    if (adding.current || !draft.trim()) return;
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
    <div data-testid="comments-block">
      {payload && <DraftStatus draft={local} />}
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
                  {c.author.displayName} · {formatDateTime(c.createdAt)}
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
                    {(c.author.id === me.id || canDirect) && (
                      <button
                        type="button"
                        className="link"
                        onClick={() => void run(() => api.deleteComment(project.id, c.id))}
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
                  className="form"
                  aria-label={t('Edit comment')}
                  onSubmit={(e: SubmitEvent) => {
                    e.preventDefault();
                    if (editing.base !== c.body) return;
                    void run(() =>
                      api.updateComment(project.id, c.id, { body: editing.body.trim() }),
                    ).then((ok) => ok && setEditing(null));
                  }}
                >
                  <MentionTextarea
                    value={editing.body}
                    onChange={(body) => setEditing({ ...editing, body })}
                    rows={3}
                    aria-label={t('Comment text')}
                    autoFocus
                  />
                  {editing.base !== c.body && (
                    <div className="draft-conflict" role="alert">
                      {t('{field} changed while you were editing.', { field: t('Comment') })}
                      <blockquote>{c.body}</blockquote>
                      <button
                        type="button"
                        onClick={() => setEditing({ ...editing, base: c.body })}
                      >
                        {t('Keep my draft')}
                      </button>
                      <button type="button" onClick={() => setEditing(null)}>
                        {t('Use saved version')}
                      </button>
                    </div>
                  )}
                  <div className="row">
                    <button
                      type="submit"
                      className="primary"
                      disabled={editing.base !== c.body || editing.body.trim() === ''}
                    >
                      {t('Save')}
                    </button>
                    <button type="button" onClick={() => setEditing(null)}>
                      {t('Cancel')}
                    </button>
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
          className="form"
          aria-label={t('Add comment')}
          onSubmit={(e: SubmitEvent) => {
            e.preventDefault();
            void add();
          }}
        >
          <label>
            {t('Comment')}
            <MentionTextarea
              value={draft}
              onChange={setDraft}
              rows={2}
              placeholder={t('Notes for the team, review findings, build references…')}
            />
          </label>
          <div>
            <button type="submit" disabled={pending || draft.trim() === ''}>
              {t('Add comment')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
