import type { ActivityEntry, BoardColumn } from '@gameweld/domain';
import { useContext, type ComponentProps, type ReactNode } from 'react';
import { LocaleContext, t } from '../i18n/index.ts';
import { CardIcon } from './CardIcon.tsx';
import { parseDay } from './TaskBadges.tsx';

type EventStyle = {
  icon: ComponentProps<typeof CardIcon>['name'];
  tone: 'code' | 'accent' | 'ok' | 'warn' | 'error';
  label: string;
};

const events: Record<string, EventStyle> = {
  'task.moved': { icon: 'transfer', tone: 'code', label: 'Task moved' },
  'task.created': { icon: 'add', tone: 'code', label: 'Task created' },
  'task.placed': { icon: 'board', tone: 'code', label: 'Task placed on the Workboard' },
  'task.placed_as_exception': { icon: 'board', tone: 'warn', label: 'Task placed outside scope' },
  'task.returned': { icon: 'withdraw', tone: 'warn', label: 'Task returned to Breakdown' },
  'scope.added': { icon: 'parent', tone: 'accent', label: 'Added to scope' },
  'scope.removed': { icon: 'leave', tone: 'warn', label: 'Removed from scope' },
  'request.created': { icon: 'inbox', tone: 'accent', label: 'Request submitted' },
  'request.approved': { icon: 'complete', tone: 'ok', label: 'Request approved' },
  'request.rejected': { icon: 'close', tone: 'error', label: 'Request rejected' },
  'request.withdrawn': { icon: 'withdraw', tone: 'warn', label: 'Request withdrawn' },
  'column.created': { icon: 'add', tone: 'ok', label: 'Column added' },
  'column.deleted': { icon: 'trash', tone: 'error', label: 'Column deleted' },
  'column.updated': { icon: 'edit', tone: 'warn', label: 'Column renamed' },
  'board.created': { icon: 'add', tone: 'ok', label: 'Workboard created' },
  'board.updated': { icon: 'board', tone: 'accent', label: 'Workboard renamed' },
  'board.archived': { icon: 'archive', tone: 'warn', label: 'Workboard archived' },
};

function change(before: string, after: string) {
  return (
    <span className="timeline-change">
      <span className="timeline-old">{before}</span>
      <CardIcon name="arrow" />
      <span className="sr-only"> → </span>
      <span className="timeline-new">{after}</span>
    </span>
  );
}

function count(label: string, value: unknown) {
  if (typeof value !== 'number') return null;
  return (
    <>
      <span className="timeline-stat">
        <CardIcon name="parent" />
        {label}
      </span>
      <b className="timeline-value">{value}</b>
    </>
  );
}

function describe(
  entry: ActivityEntry,
  columns: ReadonlyMap<string, string>,
  date: Intl.DateTimeFormat,
) {
  const { action, previous: p, next: n } = entry;
  let style: EventStyle = events[action] ?? { icon: 'info', tone: 'accent', label: action };
  let title = entry.entityTitle;
  let detail: ReactNode = null;
  switch (action) {
    case 'task.moved': {
      const from = typeof p?.columnId === 'string' ? columns.get(p.columnId) : null;
      const to = typeof n?.columnId === 'string' ? columns.get(n.columnId) : null;
      if (from && to && p?.columnId !== n?.columnId) detail = change(from, to);
      break;
    }
    case 'task.created':
      if (typeof n?.title === 'string') title = n.title;
      break;
    case 'scope.added':
      detail = count(t('Cards added'), n?.placedTasks);
      break;
    case 'scope.removed':
      if (n?.reason === 'item accepted' || n?.reason === 'item archived') {
        detail = (
          <>
            <span>{n.reason === 'item accepted' ? t('Item accepted.') : t('Item archived.')}</span>
            {count(t('Cards removed'), n.removedTasks)}
          </>
        );
      } else if (typeof n?.returned === 'boolean') {
        detail = count(
          n.returned
            ? t('Tasks returned to Breakdown')
            : t('Unfinished tasks left on the Workboard'),
          n.unfinishedTasks,
        );
      }
      break;
    case 'request.created':
    case 'request.approved':
    case 'request.rejected': {
      const text = n?.note ?? n?.reason;
      if (typeof text === 'string' && text)
        detail = (
          <span className="timeline-quote">
            <CardIcon name="chat" />
            <span>{text}</span>
          </span>
        );
      break;
    }
    case 'board.created':
    case 'column.created':
      if (typeof n?.name === 'string') title = n.name;
      break;
    case 'column.deleted':
      if (typeof p?.name === 'string') title = p.name;
      break;
    case 'board.archived':
      detail = count(t('Tasks returned to Breakdown'), n?.returnedTasks);
      break;
    case 'board.updated':
    case 'column.updated': {
      const before = p?.name,
        after = n?.name;
      const renamed = typeof before === 'string' && typeof after === 'string' && before !== after;
      if (renamed) {
        title = null;
        detail = change(before, after);
      } else if (action === 'column.updated') {
        style = { icon: 'transfer', tone: 'warn', label: 'Column moved' };
        if (typeof n?.name === 'string') title = n.name;
      } else {
        title = null;
        style = { ...style, label: 'Workboard edited' };
      }
      if (action === 'board.updated' && p?.endsOn !== n?.endsOn) {
        const label = n?.endsOn ? 'Workboard end date set' : 'Workboard end date cleared';
        if (!renamed) style = { icon: 'calendar', tone: 'code', label };
        detail = (
          <>
            {detail}
            {renamed && <span>{t(label)}</span>}
            {typeof n?.endsOn === 'string' && (
              <span className="timeline-value">{date.format(parseDay(n.endsOn))}</span>
            )}
          </>
        );
      }
      break;
    }
  }
  return { ...style, title, detail };
}

export function BoardTimeline({
  entries,
  columns,
}: {
  entries: ActivityEntry[];
  columns: BoardColumn[];
}) {
  const { lang } = useContext(LocaleContext);
  if (!entries.length)
    return (
      <div className="timeline-empty">
        <CardIcon name="reset" size={27} />
        <strong>{t('No activity yet')}</strong>
        <span>{t('Changes to this Workboard will appear here.')}</span>
      </div>
    );
  const date = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric' });
  const time = new Intl.DateTimeFormat(lang, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const groups = new Map<string, ActivityEntry[]>();
  for (const entry of entries) {
    const day = date.format(new Date(entry.createdAt));
    const group = groups.get(day);
    if (group) group.push(entry);
    else groups.set(day, [entry]);
  }
  // The log is newest first. Undo each column change so older moves use the names at that time.
  const names = new Map(columns.map((c) => [c.id, c.name]));
  return (
    <>
      {Array.from(groups, ([day, rows]) => (
        <section key={day} className="timeline-group">
          <h4 className="timeline-date">
            <CardIcon name="calendar" />
            <strong>{day}</strong>
          </h4>
          <ol>
            {rows.map((entry) => {
              const { icon, tone, label, title, detail } = describe(entry, names, date);
              if (entry.entityType === 'board_column' && typeof entry.previous?.name === 'string') {
                names.set(entry.entityId, entry.previous.name);
              }
              return (
                <li
                  key={entry.id}
                  className={'timeline-entry timeline-' + tone}
                  data-testid="history-entry"
                >
                  <div className="timeline-badge">
                    <CardIcon name={icon} size={16} />
                  </div>
                  <div className="timeline-body">
                    <div className="timeline-meta">
                      <strong>{entry.actor?.displayName ?? t('System')}</strong>
                      <time dateTime={entry.createdAt}>
                        {time.format(new Date(entry.createdAt))}
                      </time>
                    </div>
                    <div className="timeline-message">
                      <span className="timeline-event">{t(label)}</span>
                      {title && <strong className="timeline-name">{title}</strong>}
                    </div>
                    {detail && <div className="timeline-detail">{detail}</div>}
                    {entry.via && (
                      <div className="timeline-via" data-testid="history-via">
                        <CardIcon name="code" />
                        {t('via {token}', { token: entry.via })}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </>
  );
}
