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
    archived: 'Archived',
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
  const [extra, setExtra] = useState<{ key: string; data: ProductionDetails } | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const query = new URLSearchParams({
    metric,
    weeks: String(report.weeksRequested),
    tz: report.tz,
    ...filters,
  }).toString();
  const key = project.id + report.asOf + query;
  const page = extra?.key === key ? extra.data : initial;
  const [loaded, setLoaded] = useState('');
  useEffect(() => {
    setCursor(null);
    setFailed(false);
  }, [key]);
  useEffect(() => {
    if (initial && !cursor) return;
    const controller = new AbortController();
    const params = new URLSearchParams(query);
    if (cursor) params.set('cursor', cursor);
    const timer = setTimeout(() => {
      api
        .productionDetails(project.id, params, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) return;
          setExtra((prev) => ({
            key,
            data: {
              ...result,
              rows: [
                ...(cursor ? (prev?.key === key ? prev.data.rows : (initial?.rows ?? [])) : []),
                ...result.rows,
              ],
            },
          }));
          setLoaded(key + (cursor ?? ''));
          setFailed(false);
        })
        .catch(() => {
          if (!controller.signal.aborted) setFailed(true);
        });
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, query, cursor, attempt, project.id, initial]);
  const busy = (!initial || cursor !== null) && loaded !== key + (cursor ?? '');
  const more = failed ? (
    <LoadError
      message={t('Could not load data')}
      retry={() => {
        setFailed(false);
        setCursor(null);
        retry((n) => n + 1);
      }}
    />
  ) : busy ? (
    <p className="muted small" role="status">
      {t('Loading…')}
    </p>
  ) : page?.nextCursor ? (
    <button onClick={() => setCursor(page.nextCursor)}>{t('Show more')}</button>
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
                        {r.title ?? '—'} {r.archived && t('Archived')}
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
