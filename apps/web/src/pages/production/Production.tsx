import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { ProductionReport, ProductionView, ProductionGap } from '@gameweld/domain';
import { api, ApiError } from '../../api.ts';
import { formatDate, formatDateTime, t, tp } from '../../i18n/index.ts';
import { useLocalDay } from '../../localDay.tsx';
import { LoadError } from '../../components/LoadError.tsx';
import { useProject } from '../ProjectPage.tsx';
import { Active, Changes, Summary, TrendsPanel } from './Trends.tsx';
import { number, Panel, useDetails, weekRange } from './common.tsx';
import './production.css';

type PaceReport = Extract<ProductionReport, { view: 'pace' }>;
type Selected = Map<string, string>;

function Pace({
  report,
  chosen,
  choose,
  horizon,
  setHorizon,
}: {
  report: PaceReport;
  chosen: Selected;
  choose: (items: Selected) => void;
  horizon: number;
  setHorizon: (n: number) => void;
}) {
  const [search, setSearch] = useState('');
  const { page, more } = useDetails(
    report,
    'pace_candidates',
    search ? { q: search } : {},
    search ? undefined : report.candidates,
  );
  const count = [...chosen.values()].filter((at) => at >= report.from && at < report.to).length;
  const weeks = report.completeWeeks,
    rate = count / weeks;
  const valid = count >= 3 && weeks >= 4 && report.gaps.every((g) => g.reason === 'before_project');
  return (
    <div className="overview-grid">
      <Panel title={t('Comparable layers')}>
        <p className="small muted">
          {t(
            'Select similar layers first accepted in this period. Your selection stays in this view.',
          )}
        </p>
        <input
          type="search"
          value={search}
          maxLength={100}
          onChange={(e) => setSearch(e.target.value)}
          aria-label={t('Search layers')}
          placeholder={t('Search layers')}
        />
        {page && (
          <div className="row between">
            <span>{t('Selected {n} · Matches {m}', { n: count, m: page.total })}</span>
            <button className="link" disabled={!chosen.size} onClick={() => choose(new Map())}>
              {t('Clear selection')}
            </button>
          </div>
        )}
        <div>
          {page?.rows.map((r) => (
            <div key={r.id} className="production-choice">
              <label>
                <input
                  type="checkbox"
                  checked={chosen.has(r.itemId!)}
                  onChange={(e) => {
                    const next = new Map(chosen);
                    if (e.target.checked) next.set(r.itemId!, r.at);
                    else next.delete(r.itemId!);
                    choose(next);
                  }}
                />
                <span>
                  {r.title} {r.archived && <small>({t('Archived')})</small>}{' '}
                  {r.after === 'reopened' && <small>({t('Reopened')})</small>}
                </span>
              </label>
              <span className="small muted">{formatDate(r.at)}</span>
              {!r.archived && <Link to={'../breakdown/' + r.itemId}>{t('Details')}</Link>}
            </div>
          ))}
        </div>
        {more}
      </Panel>
      <Panel title={t('How much more at this pace?')}>
        <div className="row between">
          <span>{t('Selected layers')}</span>
          <b>
            {count} / {weeks} {tp(weeks, 'week')}
          </b>
        </div>
        <div className="row between">
          <span>{t('Average pace')}</span>
          <strong>{valid ? t('{n} per week', { n: number(rate, 2) }) : '—'}</strong>
        </div>
        <label className="production-horizon">
          {t('Production weeks left')} <b>{horizon}</b>
          <input
            type="range"
            min="1"
            max="24"
            value={horizon}
            onChange={(e) => setHorizon(+e.target.value)}
          />
        </label>
        <p className="muted small">{t('Allow for stabilisation before setting the time left.')}</p>
        <div className="production-reading row between" aria-live="polite">
          <span>{t('Equivalent layers')}</span>
          <b className="stat-value">{valid ? number(rate * horizon, 2) : '—'}</b>
        </div>
        {!valid && (
          <p className="small">
            {weeks < 4
              ? t('At least four full weeks are needed.')
              : count < 3
                ? t('Select at least three comparable layers.')
                : t('Try a shorter period with complete data.')}
          </p>
        )}
        <details>
          <summary>{t('How is this calculated?')}</summary>
          <p>
            {t(
              'First acceptances divided by full weeks, including quiet weeks, multiplied by weeks left. The result is a scenario, not a release date.',
            )}
          </p>
        </details>
        <p className="small muted">
          {t(
            'Assumes similar work and team availability. Include slower layers too and account for large work still in progress.',
          )}
        </p>
      </Panel>
    </div>
  );
}

function Coverage({ report }: { report: ProductionReport }) {
  const reasons: Record<ProductionGap['reason'], string> = {
    before_project: t('Before the first full week'),
    import: t('Scope history incomplete before import'),
    missing_event: t('Missing start or history event'),
    unknown_scope: t('Some completions have no recorded scope'),
    bad_order: t('Inconsistent event order'),
  };
  if (!report.gaps.length) return null;
  const missing = report.gaps.filter((g) => g.reason === 'before_project').length;
  const full = report.weeksRequested - missing;
  const groups = new Map<string, Set<string>>();
  for (const gap of report.gaps) {
    const items = groups.get(gap.reason) ?? new Set();
    items.add(gap.week ? weekRange(gap.week) : t('Now'));
    groups.set(gap.reason, items);
  }
  return (
    <details className="production-gap">
      <summary>
        {!full ? t('No full week yet') : t('Partial data')}
        {missing && full
          ? ' · ' + t('{n} of {total} full weeks', { n: full, total: report.weeksRequested })
          : ''}
      </summary>
      {[...groups].map(([key, dates]) => (
        <p className="small" key={key}>
          {reasons[key as ProductionGap['reason']]} · {[...dates].join(', ')}
        </p>
      ))}
    </details>
  );
}
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
export default function Production({
  view,
  weeks,
  setWeeks,
}: {
  view: ProductionView;
  weeks: number;
  setWeeks: (n: number) => void;
}) {
  const { project, dataVersion } = useProject();
  const [picked, pick] = useState('');
  const [chosen, choose] = useState<Selected>(new Map());
  const [horizon, setHorizon] = useState(6);
  const [tz, setZone] = useState(zone);
  const today = useLocalDay();
  const [refresh, update] = useState(0);
  const [failed, setFailed] = useState(false);
  const [result, setResult] = useState<{ key: string; report: ProductionReport } | null>(null);
  const key = [project.id, view, weeks, tz, today].join('/');
  const report = result?.key === key ? result.report : null;
  useEffect(() => {
    function resume() {
      if (!document.hidden) {
        setZone(zone());
        update((v) => v + 1);
      }
    }
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    const params = new URLSearchParams({ weeks: String(weeks), tz });
    setFailed(false);
    async function load() {
      try {
        const next = await api.production(
          project.id,
          new URLSearchParams({ ...Object.fromEntries(params), view }),
          signal,
        );
        if (signal.aborted) return;
        if (next.view === 'pace') {
          // Check selected IDs beyond the first page without dropping choices outside this window.
          const unchecked = new Set(
            [...chosen].filter(([, at]) => at >= next.from && at < next.to).map(([id]) => id),
          );
          let page = next.candidates;
          while (unchecked.size) {
            for (const r of page.rows) unchecked.delete(r.itemId!);
            if (!unchecked.size || !page.nextCursor) break;
            params.set('metric', 'pace_candidates');
            params.set('cursor', page.nextCursor);
            page = await api.productionDetails(project.id, params, signal);
          }
          if (signal.aborted) return;
          if (unchecked.size)
            choose((prev) => new Map([...prev].filter(([id]) => !unchecked.has(id))));
        }
        setResult({ key, report: next });
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          setResult(null);
          choose(new Map());
        }
        setFailed(true);
      }
    }
    const timer = setTimeout(() => void load(), 100);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, view, weeks, tz, project.id, dataVersion, refresh]);
  return (
    <>
      <div className="row between production-toolbar">
        <label className="row">
          {t('Full weeks')}
          <select value={weeks} onChange={(e) => setWeeks(+e.target.value)}>
            {[4, 8, 12].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        {report && (
          <span className="muted small">
            {formatDate(report.from)} – {formatDate(new Date(Date.parse(report.to) - 1))} ·{' '}
            {report.tz} · {t('As of {date}', { date: formatDateTime(report.asOf) })}
          </span>
        )}
      </div>
      {failed && (
        <LoadError message={t('Could not load data')} retry={() => update((n) => n + 1)} />
      )}
      {!report && !failed && <p role="status">{t('Loading…')}</p>}
      {report && (
        <>
          <Coverage report={report} />
          {(report.view === 'scope' || report.view === 'flow') && (
            <>
              <Summary report={report} />
              <TrendsPanel key={report.view} report={report} picked={picked} pick={pick} />
            </>
          )}
          {report.view === 'flow' && <Active report={report} />}
          {report.view === 'changes' && <Changes report={report} />}
          {report.view === 'pace' && (
            <Pace
              report={report}
              chosen={chosen}
              choose={choose}
              horizon={horizon}
              setHorizon={setHorizon}
            />
          )}
        </>
      )}
    </>
  );
}
