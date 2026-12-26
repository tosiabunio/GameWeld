import type { BoardSummary } from '@gameweld/domain';
import { useContext, useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { LocaleContext, t } from '../i18n/index.ts';
import { useProject } from '../pages/ProjectPage.tsx';
import { CardIcon } from './CardIcon.tsx';
import { LoadError } from './LoadError.tsx';

/** The return link and the archive panel share one list, refreshed after a board switch. */
export function useBoardList(projectId: string, except: string | null | undefined) {
  const { dataVersion } = useProject();
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (except === undefined) return; // The requested Workboard is still loading.
    let current = true;
    void api.boards(projectId).then(
      (all) => {
        if (!current) return;
        setBoards(all.sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? '')));
        setFailed(false);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [projectId, except, dataVersion, retry]);

  const current = boards.filter((b) => b.projectId === projectId);
  return {
    hasActive: current.some((b) => b.state === 'active'),
    visible: current.filter((b) => b.state === 'archived' && b.id !== except),
    failed,
    retry: () => setRetry((n) => n + 1),
  };
}

/** Past Workboards, grouped by the local date of archival, newest first. */
export function ArchivedBoards({ list }: { list: ReturnType<typeof useBoardList> }) {
  const { visible, failed, retry } = list;
  const { lang } = useContext(LocaleContext);
  const titleId = useId();
  const listId = useId();
  const [open, setOpen] = useState(true);
  if (!visible.length && !failed) return null;

  const month = new Intl.DateTimeFormat(lang, { month: 'short' });
  const fullDate = new Intl.DateTimeFormat(lang, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const years = new Map<string, BoardSummary[]>();
  if (open)
    for (const board of visible) {
      const year = board.archivedAt
        ? String(new Date(board.archivedAt).getFullYear())
        : t('Undated');
      const group = years.get(year);
      if (group) group.push(board);
      else years.set(year, [board]);
    }

  return (
    <section className="archived-boards" aria-labelledby={titleId}>
      <h3>
        <button
          type="button"
          className="archive-head"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen(!open)}
        >
          <CardIcon name="archive" size={19} />
          <strong id={titleId}>{t('Archived Workboards')}</strong>
          <span className="archive-total">{visible.length}</span>
          <CardIcon name="down" size={16} />
        </button>
      </h3>
      <div id={listId} hidden={!open}>
        {failed && (
          <LoadError small message={t('Could not load archived Workboards')} retry={retry} />
        )}
        {Array.from(years, ([year, group]) => (
          <section key={year}>
            <h4 className="archive-year">
              <CardIcon name="calendar" />
              <strong>{year}</strong>
            </h4>
            <ul className="archive-list">
              {group.map((b) => {
                const date = b.archivedAt ? new Date(b.archivedAt) : null;
                const archived = date
                  ? t('Archived on {date}', { date: fullDate.format(date) })
                  : t('Undated');
                return (
                  <li key={b.id}>
                    <Link
                      className="archive-card"
                      to={'/projects/' + b.projectId + '/board/' + b.id}
                      aria-label={b.name}
                      aria-description={archived}
                    >
                      {date && b.archivedAt ? (
                        <time className="archive-badge" dateTime={b.archivedAt} title={archived}>
                          <strong>{date.getDate()}</strong>
                          <span>{month.format(date).replace(/\.$/, '')}</span>
                        </time>
                      ) : (
                        <span className="archive-badge">
                          <CardIcon name="board" size={16} />
                        </span>
                      )}
                      <span className="archive-copy">
                        <strong className="archive-title">{b.name}</strong>
                        {b.description.trim() && (
                          <span className="archive-desc">{b.description}</span>
                        )}
                      </span>
                      <CardIcon name="next" size={16} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {visible.length > 0 && (
          <footer className="archive-foot">
            <CardIcon name="lock" size={15} />
            <span>{t('Read-only snapshots from the day of archiving')}</span>
          </footer>
        )}
      </div>
    </section>
  );
}
