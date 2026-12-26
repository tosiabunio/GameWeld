import type {
  BacklogItem,
  BoardView,
  CreateRequestInput,
  Task,
  TaskCategory,
  WorkRequest,
} from '@gameweld/domain';
import {
  CATEGORY_LABELS,
  TASK_CATEGORIES,
  TASK_CATEGORY_LABELS,
  todoKindFor,
} from '@gameweld/domain';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { formatDate, t } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { useLatestRequest } from '../useLatestRequest.ts';
import { initialsFor } from './Brand.tsx';
import { CardIcon } from './CardIcon.tsx';
import { LoadError } from './LoadError.tsx';
import { useProject } from '../pages/ProjectPage.tsx';
import { useCurrentUser } from '../session.tsx';

/**
 * Section 9: the lightweight list of out-of-scope placement requests. Members ask here or from a
 * task's row in the Breakdown; Directors approve or reject with a note; requesters can withdraw;
 * everyone sees the history.
 */
export function RequestsPanel({
  board,
  onBoardChanged,
}: {
  board: BoardView;
  onBoardChanged: () => Promise<void>;
}) {
  const { project, dataVersion } = useProject();
  const me = useCurrentUser();
  const canDecide = project.permissions['out_of_scope.approve'] && board.state === 'active';
  // A Director has no one to ask: "+ New task" on a To Do column places outside work directly.
  const canRequest = project.permissions['task.work'] && board.state === 'active' && !canDecide;
  const [asking, setAsking] = useState(false);
  const [requests, setRequests] = useState<WorkRequest[] | null>(null);
  const [open, setOpen] = useState(board.counts.pendingRequests > 0);
  const [showDecided, setShowDecided] = useState(false);
  const [deciding, setDeciding] = useState<{ id: string; verb: 'approve' | 'reject' } | null>(null);
  const latest = useLatestRequest();
  const [error, setError] = useErrorMessage();

  const [loadFailed, setLoadFailed] = useState(false);
  const reload = useCallback(async () => {
    const current = latest();
    try {
      const list = await api.requests(project.id, board.id);
      if (!current()) return;
      setRequests(list);
      setLoadFailed(false);
    } catch {
      // The requests that are shown stay. With none shown yet, there is another try to offer.
      if (current()) setLoadFailed(true);
    }
  }, [project.id, board.id, latest]);

  useEffect(() => {
    void reload();
  }, [reload, board.counts.pendingRequests, dataVersion]);

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setError(null);
    let ok = true;
    try {
      await action();
    } catch (e) {
      ok = false;
      setError('Something went wrong', e);
    }
    await reload();
    await onBoardChanged();
    return ok;
  }

  const pending = (requests ?? []).filter((r) => r.status === 'pending');
  const decided = (requests ?? []).filter((r) => r.status !== 'pending');
  if (requests !== null && requests.length === 0 && !canDecide && !canRequest) return null;

  const count = requests === null ? board.counts.pendingRequests : pending.length;
  return (
    <section className="panel requests" aria-labelledby="requests-heading" data-testid="requests">
      <div className="request-head">
        <h3 id="requests-heading">
          <button
            type="button"
            className="request-toggle"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
          >
            <CardIcon name="inbox" size={19} />
            <strong>{t('Out-of-scope requests')}</strong>
            <span className={'request-count' + (count ? ' active' : '')}>{count}</span>
            <CardIcon name="down" size={16} />
          </button>
        </h3>
        {canRequest && !asking && (
          <button
            type="button"
            className="request-create"
            onClick={() => {
              setOpen(true);
              setAsking(true);
            }}
          >
            <CardIcon name="add" size={15} />
            {t('New request')}
          </button>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {/* Keep unsent form text when the panel is folded. */}
      {(open || asking || deciding) && (
        <div hidden={!open} className="request-body">
          {asking && canRequest && (
            <NewRequestForm
              board={board}
              onSend={(input) => run(() => api.createRequest(project.id, board.id, input))}
              onClose={() => setAsking(false)}
            />
          )}
          {loadFailed && (
            <LoadError
              small
              message={t('Could not load the requests')}
              retry={() => void reload()}
            />
          )}
          {!requests && !loadFailed && <p className="muted small">{t('Loading…')}</p>}
          {requests && !pending.length && !asking && !(showDecided && decided.length) && (
            <div className="request-empty">
              <CardIcon name="complete" size={24} />
              <strong>{t('No pending requests')}</strong>
              {board.state === 'active' && (
                <span>
                  {t('Requests to add tasks outside the Workboard scope will appear here.')}
                </span>
              )}
            </div>
          )}
          {pending.length > 0 && (
            <ul className="request-grid">
              {pending.map((r) => {
                const own = r.requester.id === me.id && board.state === 'active';
                const { title, category } = r.task;
                return (
                  <li key={r.id} data-testid="request" className={'request-card ' + category}>
                    <div className="request-top">
                      <strong className="request-title">{title}</strong>
                      <span className="request-type">
                        <CardIcon name={category} size={13} />
                        {t(TASK_CATEGORY_LABELS[category])}
                      </span>
                    </div>
                    <RequestItem request={r} projectId={project.id} />
                    <div className="request-by">
                      <span className="request-who">
                        <span aria-hidden="true" className="request-avatar">
                          {initialsFor(r.requester.displayName)}
                        </span>
                        {r.requester.displayName}
                      </span>
                      <RequestDate value={r.createdAt} />
                    </div>
                    {r.reason && <RequestNote text={r.reason} />}
                    {canDecide && deciding?.id === r.id ? (
                      <DecisionForm
                        key={deciding.verb}
                        board={board}
                        request={r}
                        verb={deciding.verb}
                        onCancel={() => setDeciding(null)}
                        onSubmit={async (note) => {
                          const ok = await run(() =>
                            api.decideRequest(project.id, board.id, r.id, deciding.verb, { note }),
                          );
                          if (ok) setDeciding((current) => (current === deciding ? null : current));
                        }}
                      />
                    ) : (
                      (canDecide || own) && (
                        <div className="request-actions">
                          {own && (
                            <button
                              type="button"
                              onClick={() =>
                                void run(() => api.withdrawRequest(project.id, board.id, r.id))
                              }
                              aria-label={t('Withdraw request for {title}', { title })}
                            >
                              <CardIcon name="withdraw" size={15} />
                              {t('Withdraw request', undefined, 'board')}
                            </button>
                          )}
                          {canDecide && (
                            <>
                              <button
                                type="button"
                                className="request-reject"
                                onClick={() => setDeciding({ id: r.id, verb: 'reject' })}
                                aria-label={t('Reject request for {title}', { title })}
                              >
                                <CardIcon name="close" size={15} />
                                {t('Reject')}
                              </button>
                              <button
                                type="button"
                                className="primary"
                                onClick={() => setDeciding({ id: r.id, verb: 'approve' })}
                                aria-label={t('Approve request for {title}', { title })}
                              >
                                <CardIcon name="done" size={15} />
                                {t('Approve')}
                              </button>
                            </>
                          )}
                        </div>
                      )
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {decided.length > 0 && (
            <div className="request-history">
              <button
                type="button"
                className="request-toggle"
                aria-expanded={showDecided}
                onClick={() => setShowDecided(!showDecided)}
              >
                <CardIcon name="reset" size={16} />
                <strong>{t('Request history')}</strong>
                <span className="request-count">{decided.length}</span>
                <CardIcon name="down" size={16} />
              </button>
              {showDecided && (
                <ul>
                  {decided.map((r) => (
                    <PastRequest key={r.id} request={r} projectId={project.id} />
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function RequestDate({ value }: { value: string }) {
  return (
    <time className="request-date" dateTime={value}>
      <CardIcon name="calendar" size={13} />
      {formatDate(value, { day: 'numeric', month: 'short', year: 'numeric' })}
    </time>
  );
}

function RequestItem({ request, projectId }: { request: WorkRequest; projectId: string }) {
  return (
    <div className="request-link">
      <CardIcon name="parent" />
      {request.status === 'pending' ? (
        <Link
          className="request-parent"
          to={'/projects/' + projectId + '/breakdown/' + request.item.id}
        >
          {request.item.title}
        </Link>
      ) : (
        <span>{request.item.title}</span>
      )}
    </div>
  );
}

function RequestNote({ text }: { text: string }) {
  return (
    <div className="request-reason">
      <CardIcon name="chat" size={15} />
      <span>{text}</span>
    </div>
  );
}

function PastRequest({ request: r, projectId }: { request: WorkRequest; projectId: string }) {
  const approved = r.status === 'approved',
    rejected = r.status === 'rejected';
  return (
    <li className={'request-past ' + r.status}>
      <div className="request-top">
        <strong className="request-title">{r.task.title}</strong>
        <span className="request-type">
          <CardIcon name={approved ? 'done' : rejected ? 'close' : 'withdraw'} size={13} />
          {approved
            ? t('Approved')
            : rejected
              ? t('Rejected', undefined, 'request')
              : t('Withdrawn')}
        </span>
      </div>
      <RequestItem request={r} projectId={projectId} />
      <div className="request-by">
        <span className="request-people">
          {r.requester.displayName}
          {r.decidedBy && (
            <>
              <CardIcon name="arrow" />
              {r.decidedBy.displayName}
            </>
          )}
        </span>
        {r.decidedAt && <RequestDate value={r.decidedAt} />}
      </div>
      {r.decisionNote && <RequestNote text={r.decisionNote} />}
    </li>
  );
}

function DecisionForm({
  board,
  request,
  verb,
  onCancel,
  onSubmit,
}: {
  board: BoardView;
  request: WorkRequest;
  verb: 'approve' | 'reject';
  onCancel: () => void;
  onSubmit: (note: string) => Promise<void>;
}) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const approve = verb === 'approve';
  const { title, category } = request.task;
  const column = board.columns.find((c) => c.kind === todoKindFor(category));
  return (
    <form
      className={'request-decision ' + verb}
      aria-label={
        approve
          ? t('Approve request for {title}', { title })
          : t('Reject request for {title}', { title })
      }
      onSubmit={(e) => {
        e.preventDefault();
        if (saving) return;
        setSaving(true);
        void onSubmit(note.trim()).finally(() => setSaving(false));
      }}
    >
      <div className="request-info">
        <CardIcon name={approve ? 'board' : 'info'} size={15} />
        <span>
          {approve
            ? t(
                'The task will go to the “{column}” column. The Workboard scope will stay the same.',
                { column: column?.name ?? t(TASK_CATEGORY_LABELS[category]) },
              )
            : t('The task will stay in Breakdown and will not be added to the Workboard.')}
        </span>
      </div>
      <label>
        {t('Decision note (optional)')}
        <textarea
          rows={2}
          maxLength={5000}
          autoFocus
          disabled={saving}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="request-actions">
        <button type="button" disabled={saving} onClick={onCancel}>
          {t('Cancel')}
        </button>
        <button type="submit" className={approve ? 'primary' : 'request-danger'} disabled={saving}>
          <CardIcon name={approve ? 'done' : 'close'} size={15} />
          {approve ? t('Approve and place') : t('Reject request')}
        </button>
      </div>
    </form>
  );
}

const NEW_TASK = 'new';

/**
 * Asking from the Workboard: the item outside the scope, then one of its tasks that wait unplaced
 * or a new one, which is created with the request, and optionally why now.
 */
function NewRequestForm({
  board,
  onSend,
  onClose,
}: {
  board: BoardView;
  onSend: (input: CreateRequestInput) => Promise<boolean>;
  onClose: () => void;
}) {
  const { project } = useProject();
  const [items, setItems] = useState<BacklogItem[] | null>(null);
  const [itemId, setItemId] = useState('');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [taskId, setTaskId] = useState(NEW_TASK);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TaskCategory>('code');
  const [reason, setReason] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    void api
      .backlog(project.id)
      .then((all) =>
        setItems(all.filter((i) => i.state === 'open' && !board.scope.some((s) => s.id === i.id))),
      );
  }, [project.id, board.scope]);

  // The chosen item's tasks that a request can name: unfinished, unplaced, and not asked for yet.
  useEffect(() => {
    setTasks([]);
    setTaskId(NEW_TASK);
    if (!itemId) return;
    let current = true;
    void api.tasks(project.id, itemId).then((all) => {
      if (!current) return;
      setTasks(all.filter((x) => !x.archived && !x.completed && !x.placement && !x.pendingRequest));
    });
    return () => {
      current = false;
    };
  }, [project.id, itemId]);

  const isNew = taskId === NEW_TASK;
  const ready =
    !!items?.some((item) => item.id === itemId) && (!isNew || title.trim() !== '') && !sending;

  return (
    <form
      className="request-new"
      aria-label={t('Request out-of-scope work', undefined, 'board')}
      onSubmit={(e) => {
        e.preventDefault();
        setSending(true);
        void onSend({
          ...(isNew ? { newTask: { itemId, category, title: title.trim() } } : { taskId }),
          reason: reason.trim(),
        }).then((ok) => {
          setSending(false);
          if (ok) onClose();
        });
      }}
    >
      <strong className="request-title">{t('New request')}</strong>
      <div className="request-info">
        <CardIcon name="info" size={15} />
        <span>
          {t(
            'Only the requested task will be placed on the Workboard after approval. Its Backlog item will stay out of scope.',
          )}
        </span>
      </div>
      {items !== null && items.length === 0 ? (
        <p className="muted small">{t('Every open backlog item is already in scope.')}</p>
      ) : (
        <div className="request-fields">
          <label>
            {t('Backlog item')}
            <select value={itemId} onChange={(e) => setItemId(e.target.value)} required autoFocus>
              <option value="">{t('Choose an item outside the scope…')}</option>
              {(items ?? []).map((i) => (
                <option key={i.id} value={i.id}>
                  {i.title} ({t(CATEGORY_LABELS[i.category])})
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Task')}
            <select value={taskId} onChange={(e) => setTaskId(e.target.value)} disabled={!itemId}>
              <option value={NEW_TASK}>{t('New task…')}</option>
              {tasks.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.title} ({t(TASK_CATEGORY_LABELS[task.category])})
                </option>
              ))}
            </select>
          </label>
          {isNew && (
            <>
              <label>
                {t('New task’s title')}
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={500}
                  required
                />
              </label>
              <label>
                {t('Category')}
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as TaskCategory)}
                >
                  {TASK_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {t(TASK_CATEGORY_LABELS[c])}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label>
            {t('Why now? (optional)')}
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={5000}
            />
          </label>
        </div>
      )}
      <div className="request-actions">
        <button type="button" disabled={sending} onClick={onClose}>
          {t('Cancel')}
        </button>
        <button type="submit" className="primary" disabled={!ready}>
          <CardIcon name="send" size={15} />
          {t('Send request', undefined, 'board')}
        </button>
      </div>
    </form>
  );
}
