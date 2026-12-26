import type { ActivityEntry, ActivityQuery, BoardColumn } from '@gameweld/domain';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { formatDateTime, t, tj } from '../i18n/index.ts';
import { clientId, subscribeLive } from '../live.ts';
import { useProject } from '../pages/ProjectPage.tsx';
import { BoardTimeline } from './BoardTimeline.tsx';
import { CardIcon } from './CardIcon.tsx';
import { LoadError } from './LoadError.tsx';
import { formatDay } from './TaskBadges.tsx';

const LABELS: Record<string, string> = {
  'project.created': 'created the project',
  'project.updated': 'changed project settings',
  'member.added': 'added a member',
  'member.updated': 'changed a member’s roles',
  'member.removed': 'removed a member',
  'member.invited': 'invited a member',
  'invitation.cancelled': 'cancelled an invitation',
  'item.created': 'created the item',
  'item.updated': 'edited the item',
  'item.reordered': 'reordered the item',
  'item.recategorized': 'moved the item to another category',
  'item.archived': 'archived the item',
  'item.restored': 'restored the item',
  'item.ready_for_review': 'item became Ready for Review',
  'item.reopened': 'item returned to Open',
  'item.accepted': 'accepted the item as Done',
  'item.rejected': 'rejected the item',
  'item.link_added': 'added a link',
  'item.link_removed': 'removed a link',
  'task.created': 'created the task',
  'task.updated': 'edited the task',
  'task.completed': 'completed the task',
  'task.reopened': 'reopened the task',
  'task.reparented': 'moved the task to another item',
  'task.archived': 'archived the task',
  'task.restored': 'restored the task',
  'task.placed': 'placed the task on the Workboard',
  'task.placed_as_exception': 'placed the task as out-of-scope work',
  'task.moved': 'moved the task to another column',
  'task.returned': 'returned the task to Breakdown',
  'scope.added': 'added the item to the Workboard scope',
  'scope.removed': 'removed the item from the Workboard scope',
  'board.created': 'created the Workboard',
  'board.updated': 'renamed the Workboard',
  'board.archived': 'archived the Workboard',
  'column.created': 'added a column',
  'column.updated': 'changed a column',
  'column.deleted': 'deleted a column',
  'request.created': 'requested out-of-scope placement',
  'request.withdrawn': 'withdrew a placement request',
  'request.approved': 'approved a placement request',
  'request.rejected': 'rejected a placement request',
  'attachment.added': 'added an attachment',
  'attachment.removed': 'removed an attachment',
  'dependency.added': 'added a dependency',
  'dependency.removed': 'removed a dependency',
  'project.seeded': 'seeded the demo project',
};

/** What an entry says was done. One action can stand for several things, told apart by what changed. */
function label(e: ActivityEntry): string {
  if (e.action === 'board.updated') {
    const was = (e.previous ?? {}) as Record<string, unknown>;
    const is = (e.next ?? {}) as Record<string, unknown>;
    // The Workboard's name, its end date, and its description are changed by the same action.
    if (was.name === is.name)
      return was.endsOn === is.endsOn
        ? t('edited the Workboard')
        : is.endsOn
          ? t('set the Workboard’s end date')
          : t('cleared the Workboard’s end date');
  }
  return t(LABELS[e.action] ?? e.action);
}

function detail(e: ActivityEntry): string | null {
  const n = (e.next ?? {}) as Record<string, unknown>;
  const p = (e.previous ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  switch (e.action) {
    case 'item.created':
    case 'task.created':
      return str(n.title);
    case 'item.recategorized':
      return `${str(p.category) ?? '?'} → ${str(n.category) ?? '?'}`;
    case 'member.invited':
      return str(n.email);
    case 'invitation.cancelled':
      return str(p.email);
    case 'member.updated':
      return `${(p.roles as string[] | undefined)?.join(', ') ?? ''} → ${(n.roles as string[] | undefined)?.join(', ') ?? ''}`;
    case 'item.accepted':
    case 'request.approved':
    case 'request.rejected':
      return str(n.note);
    case 'item.rejected':
    case 'request.created':
      return str(n.note) ?? str(n.reason);
    case 'attachment.added':
      return n.cover
        ? t('{file}, now the cover', { file: String(str(n.fileName)) })
        : str(n.fileName);
    case 'attachment.removed':
      return str(p.fileName);
    case 'board.updated':
      return str(p.name) !== str(n.name)
        ? `${str(p.name)} → ${str(n.name)}`
        : str(n.endsOn) && str(p.endsOn) !== str(n.endsOn)
          ? formatDay(str(n.endsOn)!)
          : null;
    case 'column.updated':
      return str(p.name) !== str(n.name) ? `${str(p.name)} → ${str(n.name)}` : null;
    case 'column.created':
    case 'column.deleted':
      return str(n.name) ?? str(p.name);
    case 'item.reopened':
    case 'item.ready_for_review':
      return str(n.reason);
    case 'scope.removed':
      return str(n.reason) === 'item accepted'
        ? t('the item was accepted; {n} of its tasks left the board', {
            n: Number(n.removedTasks ?? 0),
          })
        : null;
    default:
      return null;
  }
}

/** Activity history (Section 14) for an item, a task, or a board, newest first. */
export function History({
  query,
  columns,
  open: initiallyOpen = false,
}: {
  query: ActivityQuery;
  columns?: BoardColumn[];
  open?: boolean;
}) {
  const { project, dataVersion } = useProject();
  const [open, setOpen] = useState(initiallyOpen);
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retries, setRetries] = useState(0);
  const [ownChanges, setOwnChanges] = useState(0);

  // What others do moves the project's data on, and the history with it. What this tab does is
  // already on screen, so the project's data stays as it is, but the history has a new entry: the
  // server's word that the change is in is what brings it up.
  useEffect(() => {
    if (!open) return;
    return subscribeLive((event) => {
      if (event.p === project.id && event.c === clientId) setOwnChanges((n) => n + 1);
    });
  }, [open, project.id]);

  // An open history follows what happens, by whoever's hand.
  useEffect(() => {
    if (!open) return;
    let current = true;
    api.activity(project.id, query).then(
      (list) => {
        if (!current) return;
        setEntries(list);
        setLoadFailed(false);
      },
      // The entries that are shown stay. With none shown yet, there is another try to offer.
      () => current && setLoadFailed(true),
    );
    return () => {
      current = false;
    };
  }, [open, project.id, query.entityType, query.entityId, dataVersion, retries, ownChanges]);

  const board = query.entityType === 'workboard';
  return (
    <section
      className={'panel history-panel' + (board ? ' board-history' : '')}
      aria-labelledby="history-heading"
      data-testid="history"
    >
      <h3 id="history-heading">
        <button
          type="button"
          className={board ? 'timeline-head' : 'link'}
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
        >
          {board ? (
            <>
              <CardIcon name="reset" size={19} />
              <strong>{t('Workboard history')}</strong>
              {open && entries && <span className="timeline-count">{entries.length}</span>}
              <CardIcon name="down" size={16} />
            </>
          ) : query.entityType === 'task' || query.entityType === 'backlog_item' ? (
            <>
              <CardIcon name="reset" size={16} />
              {query.entityType === 'task' ? t('Task history') : t('History', undefined, 'item')}
              <CardIcon name="down" />
            </>
          ) : (
            <>
              {open ? '▾' : '▸'} {t('History')}
            </>
          )}
        </button>
      </h3>
      {open &&
        (entries === null ? (
          loadFailed ? (
            <LoadError
              small
              message={t('Could not load the history')}
              retry={() => {
                setLoadFailed(false);
                setRetries((n) => n + 1);
              }}
            />
          ) : (
            <p className="muted small">{t('Loading…')}</p>
          )
        ) : board ? (
          <BoardTimeline entries={entries} columns={columns ?? []} />
        ) : entries.length === 0 ? (
          <p className="muted small">{t('Nothing recorded yet.')}</p>
        ) : (
          <ul className="history-list">
            {entries.map((e) => {
              const extra = detail(e);
              return (
                <li key={e.id} data-testid="history-entry">
                  <span className="muted small">{formatDateTime(e.createdAt)}</span>{' '}
                  {tj(
                    '<1>{actor}</1> {action}',
                    {
                      actor: e.actor?.displayName ?? t('System'),
                      action: label(e),
                    },
                    { 1: (s) => <strong>{s}</strong> },
                  )}
                  {extra && <span className="muted"> · {extra}</span>}
                  {e.via && (
                    <span className="muted" data-testid="history-via">
                      {' · '}
                      {t('via {token}', { token: e.via })}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        ))}
    </section>
  );
}
