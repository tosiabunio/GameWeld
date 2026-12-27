import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  CATEGORY_LABELS,
  STATE_LABELS,
  type ProductionMetric,
  type ProductionDetails,
  type ProductionReport,
  type ProductionDuration,
} from '@gameweld/domain';
import { api } from '../../api.ts';
import { formatDate, formatDateTime, t, tp } from '../../i18n/index.ts';
import { ScrollableTable } from '../../components/ScrollableTable.tsx';
import { LoadError } from '../../components/LoadError.tsx';
import { useProject } from '../ProjectPage.tsx';

export const number = (n: number | null, digits = 1) =>
  n === null
    ? '—'
    : n.toLocaleString(document.documentElement.lang, { maximumFractionDigits: digits });
export const signed = (n: number | null) => (n !== null && n > 0 ? '+' + number(n) : number(n));
export const diff = (a: number | null, b: number | null) =>
  a === null || b === null ? null : a - b;
export function time(seconds: number | null) {
  if (seconds === null || seconds < 0) return '—';
  if (seconds < 60) return '< 1 ' + t('min');
  if (seconds < 3600) return number(seconds / 60) + ' ' + t('min');
  if (seconds < 86400) return number(seconds / 3600) + ' ' + t('h');
  const days = Math.round(seconds / 8640) / 10;
  return number(days) + ' ' + tp(days, 'day');
}
export function localDate(week: string, offset = 0) {
  return formatDate(new Date(Date.parse(week) + offset * 86400000), {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}
export function weekRange(week: string) {
  return localDate(week) + ' – ' + localDate(week, 6);
}
export function Metric({
  name,
  value,
  note,
  help,
  tone = 'parent',
}: {
  name: string;
  value: ReactNode;
  note: ReactNode;
  help: string;
  tone?: string;
}) {
  return (
    <div className={'stat stat-' + tone}>
      <span className="stat-label">{name}</span>
      <b className="stat-value">{value}</b>
      <span className="stat-note">{note}</span>
      <details>
        <summary>{t('How is this calculated?')}</summary>
        <p className="small">{help}</p>
      </details>
    </div>
  );
}
export function sample(d: ProductionDuration) {
  return t('Median · n = {n} · excluded {m}', { n: d.n, m: d.missing });
}
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel production-panel">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
export function metricLabels(): Record<ProductionMetric, string> {
  return {
    must_enter: t('Entered Must Have'),
    must_leave: t('Left Must Have'),
    must_accept: t('Accepted in Must Have'),
    must_reopen: t('Reopened in Must Have'),
    first: t('First acceptances'),
    repeat: t('Repeat acceptances'),
    cycle: t('Time to acceptance'),
    review: t('Review wait'),
    added_now: t('Tasks added since activation'),
    invalidations: t('Invalidated acceptances'),
    in_scope: t('In scope'),
    out_of_scope: t('Out of scope'),
    off_board: t('Off the board'),
    unknown: t('Unknown scope'),
    pace_candidates: t('Comparable layers'),
  };
}
function label(code: string) {
  const labels: Record<string, string> = {
    ...CATEGORY_LABELS,
    ...STATE_LABELS,
    created: 'Created',
    archived: 'In archive',
    moved: 'Moved',
  };
  return t(labels[code] ?? code);
}

export function useDetails(
  report: ProductionReport,
  metric: ProductionMetric,
  filters: Record<string, string>,
  initial?: ProductionDetails,
) {
  const { project } = useProject();
  const query = new URLSearchParams({
    metric,
    weeks: String(report.weeksRequested),
    tz: report.tz,
    ...filters,
  }).toString();
  const key = project.id + report.from + query;
  const [loaded, setLoaded] = useState<{
    key: string;
    asOf: string;
    data: ProductionDetails;
  } | null>(null);
  const [request, setRequest] = useState<{ key: string; depth: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const depth = request?.key === key ? request.depth : 1;
  const previous = loaded?.key === key ? loaded : null;
  const page = previous?.data ?? initial;
  const current = previous?.asOf === report.asOf ? previous.data : initial;
  const busy = !current || (current.nextCursor !== null && current.rows.length < depth);
  useEffect(() => {
    setFailed(false);
    if (!busy) {
      // A replacement snapshot can fit on just the first page.
      if (initial && previous && previous.asOf !== report.asOf) setLoaded(null);
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams(query);
    async function load() {
      // Keep old rows mounted during a refresh. Replay the visible pages from
      // the new snapshot, but append or retry from the last successful cursor.
      let data = current;
      try {
        do {
          if (data?.nextCursor) params.set('cursor', data.nextCursor);
          const next = await api.productionDetails(project.id, params, controller.signal);
          if (controller.signal.aborted) return;
          data = data ? { ...next, rows: [...data.rows, ...next.rows] } : next;
        } while (data.nextCursor && data.rows.length < depth);
        setLoaded({ key, asOf: report.asOf, data });
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    const timer = setTimeout(() => void load(), 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, query, report.asOf, project.id, current, previous, initial, depth, busy, attempt]);
  const more = failed ? (
    <LoadError message={t('Could not load data')} retry={() => retry((n) => n + 1)} />
  ) : busy ? (
    <p className="muted small" role="status">
      {t('Loading…')}
    </p>
  ) : page?.nextCursor ? (
    <button onClick={() => setRequest({ key, depth: page.rows.length + 1 })}>
      {t('Show more')}
    </button>
  ) : null;
  return { page, more };
}

export function Details({
  report,
  metrics,
  week,
  itemId,
}: {
  report: ProductionReport;
  metrics: ProductionMetric[];
  week?: string;
  itemId?: string;
}) {
  const [chosen, setChosen] = useState(metrics[0]!);
  const [weekly, setWeekly] = useState(true);
  const filters: Record<string, string> = {};
  if (week && weekly) filters.week = week;
  if (itemId) filters.itemId = itemId;
  const { page, more } = useDetails(report, chosen, filters);
  const labels = metricLabels();
  return (
    <div className="production-details production-list">
      <div className="row between">
        {metrics.length > 1 ? (
          <select
            aria-label={t('Metric')}
            value={chosen}
            onChange={(e) => setChosen(e.target.value as ProductionMetric)}
          >
            {metrics.map((m) => (
              <option key={m} value={m}>
                {labels[m]}
              </option>
            ))}
          </select>
        ) : (
          <strong>{labels[chosen]}</strong>
        )}
        {week && (
          <select
            aria-label={t('Detail period')}
            value={weekly ? 'week' : 'period'}
            onChange={(e) => setWeekly(e.target.value === 'week')}
          >
            <option value="week">{weekRange(week)}</option>
            <option value="period">{t('Whole period')}</option>
          </select>
        )}
      </div>
      {page &&
        (page.total ? (
          <ScrollableTable label={labels[chosen]}>
            <thead>
              <tr>
                <th>{t('Layer')}</th>
                <th>{t('Date')}</th>
                <th>
                  {labels[chosen]} ({page.total})
                </th>
              </tr>
            </thead>
            <tbody>
              {page.rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.archived || !r.itemId ? (
                      <>
                        {r.title ?? '—'} {r.archived && t('In archive')}
                      </>
                    ) : (
                      <Link to={'../breakdown/' + r.itemId}>{r.title}</Link>
                    )}
                  </td>
                  <td data-label={t('Date')}>{formatDateTime(r.at)}</td>
                  <td data-label={labels[chosen]}>
                    {r.taskTitle} {r.before && label(r.before) + ' → '}
                    {r.after && label(r.after)} {r.acceptanceNo && '#' + r.acceptanceNo}{' '}
                    {r.durationSeconds !== undefined && time(r.durationSeconds)}
                    {!r.taskTitle && !r.before && !r.acceptanceNo && labels[chosen]}
                  </td>
                </tr>
              ))}
            </tbody>
          </ScrollableTable>
        ) : (
          <p className="muted small">{t('No matching records')}</p>
        ))}
      {more}
    </div>
  );
}
