import type { Notification, NotificationSummary, WaitingEntry } from '@gameweld/domain';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { api } from '../api.ts';
import { formatDate, t, tj, tp } from '../i18n/index.ts';
import { subscribeLive } from '../live.ts';
import { ActionMenu } from './ActionMenu.tsx';
import { CardIcon } from './CardIcon.tsx';
import { Avatar } from './Brand.tsx';

/** A fallback for when live updates do not get through: how often the bell looks by itself. */
const POLL_MS = 5 * 60_000;

/**
 * The bell in the top bar. It counts what waits for the viewer's decision (placement requests to
 * decide, items to accept: states, which stay until someone decides) together with what they
 * have not read yet (events), and opens both. Live updates ring it the moment a notification is
 * made, and tell it when something in a project changed, which may be a decision that was
 * waiting. It also looks again on every move between pages, when the window comes back into
 * view, when it is opened, and now and then.
 */
export function NotificationsBell() {
  const [summary, setSummary] = useState<NotificationSummary | null>(null);
  const { pathname } = useLocation();

  const reload = useCallback(async () => {
    try {
      setSummary(await api.notifications());
    } catch {
      // The bell keeps what it last knew; the page itself reports real trouble.
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, pathname]);
  useEffect(() => {
    let soon: number | undefined;
    const unsubscribe = subscribeLive(() => {
      window.clearTimeout(soon);
      soon = window.setTimeout(() => void reload(), 300);
    });
    return () => {
      window.clearTimeout(soon);
      unsubscribe();
    };
  }, [reload]);
  useEffect(() => {
    const timer = window.setInterval(() => void reload(), POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [reload]);

  async function markRead(ids?: string[]) {
    // At once in what is shown; the next look brings the server's word.
    setSummary((was) =>
      was
        ? {
            ...was,
            unread: ids ? Math.max(0, was.unread - ids.length) : 0,
            notifications: was.notifications.map((n) =>
              !ids || ids.includes(n.id) ? { ...n, read: true } : n,
            ),
          }
        : was,
    );
    try {
      await api.markNotificationsRead(ids ? { ids } : {});
    } finally {
      void reload();
    }
  }

  const waiting = summary?.waiting ?? [];
  const notifications = summary?.notifications ?? [];
  const unread = summary?.unread ?? 0;
  const count = waiting.length + unread;
  const label =
    count === 0
      ? t('Notifications')
      : t('Notifications: {waiting} waiting for you, {unread} unread', {
          waiting: waiting.length,
          unread,
        });

  return (
    <ActionMenu
      label={label}
      triggerClassName={`quiet icon-button bell${count > 0 ? ' on' : ''}`}
      popoverClassName="notifications-popover"
      onOpen={() => void reload()}
      triggerContent={
        <>
          <CardIcon name="bell" size={16} />
          {count > 0 && (
            <span className="icon-count" data-testid="notification-count">
              {count > 99 ? '99+' : count}
            </span>
          )}
        </>
      }
    >
      <div className="notifications" data-testid="notifications">
        <div className="bell-head">
          <CardIcon name="bell" size={20} />
          <h2>{t('Notifications')}</h2>
          <button type="button" className="quiet dismiss" aria-label={t('Close')} data-close-menu>
            <CardIcon name="close" size={18} />
          </button>
        </div>
        {waiting.length > 0 && (
          <section className="decisions" aria-labelledby="waiting-heading">
            <h3 id="waiting-heading">
              {t('Waiting for you')} <span className="total">{waiting.length}</span>
            </h3>
            <ul>
              {waiting.map((entry) => (
                <li key={`${entry.kind}:${entry.task?.id ?? entry.item.id}`}>
                  <WaitingRow entry={entry} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {notifications.length === 0 ? (
          <div className="none">
            <span className="symbol">
              <CardIcon name="inbox" size={26} />
            </span>
            <strong>{t('No notifications yet')}</strong>
            <p className="muted">
              {t('New assignments, comments and decisions about your requests will appear here.')}
            </p>
          </div>
        ) : (
          <section className="events" aria-labelledby="notifications-heading">
            <div className="row between">
              <h3 id="notifications-heading">
                {t('Activity')}
                {unread > 0 && (
                  <span className="total">
                    {unread} {tp(unread, 'new', 'new')}
                  </span>
                )}
              </h3>
              {unread > 0 ? (
                <button type="button" className="link" onClick={() => void markRead()}>
                  <CardIcon name="read" size={15} />
                  {t('Mark all read')}
                </button>
              ) : (
                <span className="seen">
                  <CardIcon name="read" size={15} />
                  {t('All read')}
                </span>
              )}
            </div>
            <ul>
              {notifications.map((n) => (
                <li key={n.id} className={n.read ? undefined : 'unread'}>
                  <NotificationRow notification={n} onOpen={() => void markRead([n.id])} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </ActionMenu>
  );
}

/**
 * A notification's sentence: <1> is who did it, <2> the task or item it is about. A translation
 * puts them where its grammar wants them. The names in the text only mark the places: the
 * elements bring the real ones, so what people typed is never read as part of the sentence.
 */
function sentence(text: string, who: ReactNode, subject: ReactNode): ReactNode {
  return tj(text, undefined, { 1: () => <strong>{who}</strong>, 2: () => subject });
}

function WaitingRow({ entry }: { entry: WaitingEntry }) {
  const project = `/projects/${entry.project.id}`;
  const request = entry.kind === 'request';
  return (
    <Link
      to={request ? `${project}/board` : `${project}/breakdown/${entry.item.id}`}
      data-close-menu
      className="notification"
    >
      <span className={request ? 'symbol placement' : 'symbol'}>
        <CardIcon name={request ? 'board' : 'review'} size={18} />
      </span>
      <span className="notification-text">
        {request
          ? sentence(
              '<1>{who}</1> asks to add “<2>{task}</2>” to the Workboard',
              entry.requester?.displayName,
              <strong>{entry.task?.title}</strong>,
            )
          : sentence(
              '<2>{item}</2> is ready for review',
              null,
              <strong>{entry.item.title}</strong>,
            )}
      </span>
      <NotificationMeta time={entry.since}>
        {entry.project.name}
        {request && ` · ${entry.item.title}`}
      </NotificationMeta>
      <span className="symbol chev">
        <CardIcon name="next" size={15} />
      </span>
    </Link>
  );
}

function NotificationMeta({ time, children }: { time: string; children: ReactNode }) {
  return (
    <span className="notification-meta">
      <span className="notification-project">
        <CardIcon name="folder" size={13} />
        <span>{children}</span>
      </span>
      <span className="sr-only"> · </span>
      <time dateTime={time}>{ago(time)}</time>
    </span>
  );
}

function NotificationRow({
  notification: n,
  onOpen,
}: {
  notification: Notification;
  onOpen: () => void;
}) {
  const project = `/projects/${n.project.id}`;
  // A task opens in its window; without the page it was opened from, the app picks the task's own.
  const to = n.kind.startsWith('request.')
    ? n.kind === 'request.created' || !n.task
      ? `${project}/board`
      : `${project}/tasks/${n.task.id}`
    : n.task
      ? `${project}/tasks/${n.task.id}`
      : n.item
        ? `${project}/breakdown/${n.item.id}`
        : project;
  const approved = n.kind === 'request.approved' || n.kind === 'item.accepted';
  const who = n.actor?.displayName ?? 'GameWeld';
  const task = <strong>{n.task?.title ?? t('a task')}</strong>;
  const item = <strong>{n.item?.title ?? t('an item')}</strong>;
  return (
    <Link to={to} data-close-menu className="notification" onClick={onOpen}>
      {n.actor ? (
        <Avatar name={n.actor.displayName} url={n.actor.avatarUrl} size={30} />
      ) : (
        <span className={approved ? 'symbol approved' : 'symbol system'}>
          <CardIcon name={approved ? 'complete' : 'bell'} size={18} />
        </span>
      )}
      <span className="notification-text">
        {n.kind === 'task.assigned' &&
          sentence('<1>{who}</1> assigned <2>{task}</2> to you', who, task)}
        {n.kind === 'task.unassigned' &&
          sentence('<1>{who}</1> took <2>{task}</2> off your hands', who, task)}
        {n.kind === 'comment.added' &&
          sentence('<1>{who}</1> commented on <2>{subject}</2>', who, n.task ? task : item)}
        {n.kind === 'task.blocked' &&
          sentence('<1>{who}</1> flagged <2>{task}</2> as blocked', who, task)}
        {n.kind === 'mention' &&
          sentence('<1>{who}</1> mentioned you on <2>{subject}</2>', who, n.task ? task : item)}
        {n.kind === 'request.created' &&
          sentence('<1>{who}</1> asks to add “<2>{task}</2>” to the Workboard', who, task)}
        {n.kind === 'request.approved' &&
          sentence('Your request to place <2>{task}</2> was approved', who, task)}
        {n.kind === 'request.rejected' &&
          sentence('Your request to place <2>{task}</2> was rejected', who, task)}
        {n.kind === 'item.ready_for_review' &&
          sentence('<2>{item}</2> is ready for review', who, item)}
        {n.kind === 'item.accepted' && sentence('<1>{who}</1> accepted <2>{item}</2>', who, item)}
        {n.kind === 'item.rejected' &&
          sentence('<1>{who}</1> sent <2>{item}</2> back from review', who, item)}
        {n.detail && (
          <span className="notification-detail">{t('“{detail}”', { detail: n.detail })}</span>
        )}
      </span>
      <NotificationMeta time={n.createdAt}>
        {n.project.name}
        {n.via && ` · ${t('via {token}', { token: n.via })}`}
        {!n.read && <span className="sr-only">{` · ${t('unread')}`}</span>}
      </NotificationMeta>
      {!n.read && <span className="unread-dot" aria-hidden="true" />}
    </Link>
  );
}

/** "5 min ago", "3 h ago", then the date. */
function ago(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return t('just now');
  if (minutes < 60) return t('{n} min ago', { n: minutes });
  if (minutes < 60 * 24) return t('{n} h ago', { n: Math.round(minutes / 60) });
  return formatDate(iso);
}
