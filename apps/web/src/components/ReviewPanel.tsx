import type { BacklogItemDetail } from '@gameweld/domain';
import { useState, type SubmitEvent } from 'react';
import { api } from '../api.ts';
import { formatDateTime, t, tj } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { CardIcon } from './CardIcon.tsx';
import { useProject } from '../pages/ProjectPage.tsx';

/**
 * Section 11: acceptance is an explicit action separate from task completion. Shows the accept
 * and reject controls while the item is Ready for Review, the current acceptance while Done, the
 * acceptance history, and the consequences of changing tasks.
 */
export function ReviewPanel({
  item,
  onChanged,
}: {
  item: BacklogItemDetail;
  onChanged: () => Promise<void>;
}) {
  const { project } = useProject();
  const canAccept = project.permissions['item.accept'];
  const canReopen = project.permissions['task.work'] && !item.archived;
  const [mode, setMode] = useState<'idle' | 'accept' | 'reject'>('idle');
  const [note, setNote] = useState('');
  const [error, setError] = useErrorMessage();

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      await onChanged();
      setMode('idle');
      setNote('');
      return true;
    } catch (e) {
      setError('Something went wrong', e);
      await onChanged();
      return false;
    }
  }

  const hasHistory = item.acceptanceHistory.some((a) => a.invalidatedAt);
  if (item.state === 'open' && !hasHistory && !error) return null;

  return (
    <section
      className={`panel review group-${item.state}`}
      aria-label={t('Review')}
      data-testid="review"
    >
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {item.state === 'ready_for_review' && (
        <div className="review-state">
          <div className="review-message">
            <CardIcon name="review" size={18} />
            <div>
              <strong>{t('Every task is complete. This item is ready for approval.')}</strong>
              {!canAccept && (
                <p>
                  {t(' A Game Director or a member with the acceptance permission accepts it.')}
                </p>
              )}
              {canReopen && (
                <p data-testid="reopen-warning">
                  {t('Adding or reopening a task will return this item to Open.')}
                </p>
              )}
            </div>
          </div>
          {canAccept && mode === 'idle' && (
            <div className="row">
              <button type="button" className="primary" onClick={() => setMode('accept')}>
                <CardIcon name="done" />
                {t('Accept as Done')}
              </button>
              <button type="button" onClick={() => setMode('reject')}>
                {t('Reject')}
              </button>
            </div>
          )}
          {canAccept && mode !== 'idle' && (
            <form
              className="form"
              aria-label={mode === 'accept' ? t('Accept item') : t('Reject item')}
              onSubmit={(e: SubmitEvent) => {
                e.preventDefault();
                void run(() =>
                  mode === 'accept'
                    ? api.acceptItem(project.id, item.id, { note: note.trim() })
                    : api.rejectItem(project.id, item.id, { note: note.trim() }),
                );
              }}
            >
              <label>
                {mode === 'accept' ? t('Note (optional)') : t('What needs to change')}
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={3}
                  required={mode === 'reject'}
                  autoFocus
                />
              </label>
              {mode === 'accept' && (
                <p className="hint" data-testid="accept-consequence">
                  {item.activeBoard
                    ? t(
                        'Accepted work is finished: the item leaves the Workboard with all its tasks, freeing a place in the scope of {board}. The tasks stay complete and remain here in the Breakdown.',
                        { board: item.activeBoard.name },
                      )
                    : t(
                        'Accepted work is finished: the item leaves the Workboard with all its tasks. The tasks stay complete and remain here in the Breakdown.',
                      )}
                </p>
              )}
              {mode === 'reject' && (
                <p className="hint">
                  {t(
                    'The rejection is recorded as a comment. Then reopen a task or add a follow-up task in the Breakdown; the item stays Ready for Review until a task changes.',
                  )}
                </p>
              )}
              <div className="row">
                <button
                  type="submit"
                  className="primary"
                  disabled={mode === 'reject' && note.trim() === ''}
                >
                  {mode === 'accept' ? t('Confirm acceptance') : t('Record rejection')}
                </button>
                <button type="button" onClick={() => setMode('idle')}>
                  {t('Cancel')}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {item.state === 'done' && item.acceptance && (
        <p className="review-state" data-testid="accepted">
          {tj(
            '<1>Accepted</1> by {name} on {date}',
            {
              name: item.acceptance.acceptedBy.displayName,
              date: formatDateTime(item.acceptance.acceptedAt),
            },
            { 1: (s) => <strong>{s}</strong> },
          )}
          {item.acceptance.note && <> · {t('“{note}”', { note: item.acceptance.note })}</>}
        </p>
      )}

      {item.state === 'done' && canReopen && (
        <p className="muted small" data-testid="reopen-warning">
          {t(
            'This item is accepted. Adding or reopening a task returns it to Open; the acceptance stays in history.',
          )}
        </p>
      )}
      {hasHistory && (
        <details className="history">
          <summary>{t('Acceptance history')}</summary>
          <ul className="links">
            {item.acceptanceHistory.map((a) => (
              <li key={a.id}>
                <span>
                  {t(
                    a.invalidatedAt
                      ? 'Accepted by {name} on {date}'
                      : 'Current acceptance by {name} on {date}',
                    { name: a.acceptedBy.displayName, date: formatDateTime(a.acceptedAt) },
                  )}
                  {a.note && <> · {t('“{note}”', { note: a.note })}</>}
                </span>
                {a.invalidatedAt && (
                  <span className="muted">
                    {t('superseded {date}', { date: formatDateTime(a.invalidatedAt) })}
                    {a.invalidatedReason && ` (${a.invalidatedReason})`}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
