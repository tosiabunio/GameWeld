import { Fragment, useState, useRef, useLayoutEffect } from 'react';
import {
  CATEGORY_LABELS,
  STATE_LABELS,
  type ProductionReport,
  type ProductionMetric,
  type ProductionChanges,
} from '@gameweld/domain';
import { Link } from 'react-router';
import { formatDateTime, t } from '../../i18n/index.ts';
import { ScrollableTable } from '../../components/ScrollableTable.tsx';
import {
  Details,
  Metric,
  Panel,
  number,
  signed,
  time,
  weekRange,
  localDate,
  diff,
  sample,
} from './common.tsx';

type Trends = Extract<ProductionReport, { view: 'scope' | 'flow' }>;
type Point = { week: string; a: number | null; b: number | null; cells: string[] };

function chartRows(report: Trends): Point[] {
  if (report.view === 'flow')
    return report.weeks.map(({ week, values: v }) => ({
      week,
      a: v.first,
      b: v.repeat,
      cells: [
        number(v.first),
        number(v.repeat),
        time(v.cycle.medianSeconds),
        time(v.review.medianSeconds),
      ],
    }));
  return report.weeks.map(({ week, values: v }, index) => {
    const prev = report.weeks[index - 1]?.values ?? report.opening;
    const left = diff(v.total, v.done);
    return {
      week,
      a: v.total,
      b: v.done,
      cells: [
        number(v.total),
        number(v.done),
        number(left),
        signed(diff(left, diff(prev.total, prev.done))),
      ],
    };
  });
}
export function TrendsPanel({
  report,
  picked,
  pick,
}: {
  report: Trends;
  picked: string;
  pick: (v: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [details, setDetails] = useState(false);
  useLayoutEffect(() => {
    const box = ref.current!;
    const observer = new ResizeObserver(() => setWidth(box.clientWidth));
    observer.observe(box);
    setWidth(box.clientWidth);
    return () => observer.disconnect();
  }, []);
  const flow = report.view === 'flow';
  const rows = chartRows(report);
  const current = rows.find((p) => p.week === picked) ?? rows.at(-1)!;
  const max = Math.max(1, ...rows.map(({ a, b }) => (flow ? (a ?? 0) + (b ?? 0) : (a ?? 0))));
  const scale = Math.ceil(max / 4);
  const step = (width - 48) / rows.length,
    x = (i: number) => 32 + (i + 0.5) * step,
    y = (n: number) => 183 - (165 * n) / (4 * scale);
  const labels = flow
    ? [t('First acceptances'), t('Repeat acceptances'), t('Time to acceptance'), t('Review wait')]
    : [t('All Must Have'), t('Accepted as Done'), t('Remaining'), t('Net change')];
  const title = flow ? t('Weekly acceptances') : t('Must Have at the end of each week');
  const metrics: ProductionMetric[] = flow
    ? ['first', 'repeat', 'cycle', 'review']
    : ['must_enter', 'must_leave', 'must_accept', 'must_reopen'];
  const index = rows.indexOf(current);
  const scope = report.view === 'scope' ? report.weeks[index]!.values : null;
  return (
    <Panel title={title}>
      <div className="row production-key">
        <span className={flow ? 'key-first' : 'key-must'}>{labels[0]}</span>
        <span className={flow ? 'key-repeat' : 'key-first'}>{labels[1]}</span>
      </div>
      <div ref={ref} className="production-plot">
        {width > 48 && (
          <svg
            aria-hidden="true"
            width={width}
            height="191"
            onClick={(e) => {
              const i = Math.floor(
                (e.clientX - e.currentTarget.getBoundingClientRect().left - 32) / step,
              );
              if (rows[i]) pick(rows[i].week);
            }}
          >
            {[0, 1, 2, 3, 4].map((tick) => (
              <g key={tick}>
                <line
                  x1="32"
                  x2={width - 16}
                  y1={y(scale * tick)}
                  y2={y(scale * tick)}
                  stroke="var(--border)"
                />
                <text
                  x="27"
                  y={y(scale * tick) + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="var(--muted)"
                >
                  {scale * tick}
                </text>
              </g>
            ))}
            <rect
              x={x(index) - step * 0.45}
              y={5}
              width={step * 0.9}
              height="178"
              rx="4"
              fill="var(--accent-soft)"
            />
            {flow
              ? rows.map(({ a, b, week }, j) => {
                  if (a === null || b === null) return null;
                  const w = Math.min(44, step * 0.56);
                  return (
                    <g key={week}>
                      <rect
                        x={x(j) - w / 2}
                        y={y(a)}
                        width={w}
                        height={y(0) - y(a)}
                        fill="var(--ok)"
                      />
                      <rect
                        x={x(j) - w / 2}
                        y={y(a + b)}
                        width={w}
                        height={y(a) - y(a + b)}
                        fill="var(--accent)"
                      />
                    </g>
                  );
                })
              : (['b', 'a'] as const).map((field) => (
                  <g key={field} color={field === 'a' ? 'var(--map-must)' : 'var(--ok)'}>
                    {rows.map((r, j) => {
                      const value = r[field],
                        prev = rows[j - 1]?.[field];
                      if (value === null) return null;
                      return (
                        <g key={r.week}>
                          {prev != null && (
                            <line
                              x1={x(j - 1)}
                              y1={y(prev)}
                              x2={x(j)}
                              y2={y(value)}
                              stroke="currentColor"
                              strokeDasharray={field === 'a' ? '6 4' : undefined}
                              strokeWidth="2.5"
                            />
                          )}
                          <circle
                            cx={x(j)}
                            cy={y(value)}
                            r={(index === j ? 5 : 3) + (field === 'b' ? 1 : 0)}
                            fill="currentColor"
                          />
                        </g>
                      );
                    })}
                  </g>
                ))}
          </svg>
        )}
        {step < 65 ? (
          <label className="row">
            {t('Week')}
            <select value={current.week} onChange={(e) => pick(e.target.value)}>
              {rows.map((p) => (
                <option key={p.week} value={p.week}>
                  {weekRange(p.week)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="production-weeks">
            {rows.map((p) => (
              <button key={p.week} aria-pressed={p === current} onClick={() => pick(p.week)}>
                {localDate(p.week, 6)}
              </button>
            ))}
          </div>
        )}
      </div>
      <div aria-live="polite" className="production-reading">
        <div className="row between">
          <b>{weekRange(current.week)}</b>
          {current.cells.map((v, j) => (
            <span key={j}>
              {labels[j]} <b>{v}</b>
            </span>
          ))}
        </div>
        {scope && <p className="small muted">{balance(scope)}</p>}
        {report.view === 'flow' && (
          <p className="small muted">
            {labels[2]} · {sample(report.weeks[index]!.values.cycle)}
            <br />
            {labels[3]} · {sample(report.weeks[index]!.values.review)}
          </p>
        )}
      </div>
      <details>
        <summary>{t('Show as a table')}</summary>
        <ScrollableTable label={title}>
          <thead>
            <tr>
              <th>{t('Week')}</th>
              {labels.map((l) => (
                <th key={l}>{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.week}>
                <td>{weekRange(r.week)}</td>
                {r.cells.map((c, i) => (
                  <td key={i}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </ScrollableTable>
      </details>
      <details onToggle={(e) => setDetails(e.currentTarget.open)}>
        <summary>{t('Explore records')}</summary>
        {details && <Details metrics={metrics} report={report} week={current.week} />}
      </details>
    </Panel>
  );
}
function balance(v: Extract<ProductionReport, { view: 'scope' }>['period']) {
  return t('Entered {a} ({b} done) · Left {c} ({d} done) · Accepted {e} · Reopened {f}', {
    a: number(v.entered),
    b: number(v.enteredDone),
    c: number(v.left),
    d: number(v.leftDone),
    e: number(v.accepted),
    f: number(v.reopened),
  });
}
export function Summary({ report }: { report: Trends }) {
  if (report.view === 'scope') {
    const { period: p, opening: o } = report;
    const start = diff(o.total, o.done),
      end = diff(p.total, p.done);
    return (
      <>
        <div className="stat-row production-stats">
          <Metric
            name={t('Remaining in Must Have')}
            value={number(end)}
            note={t('At the start {n} · change {d}', {
              n: number(start),
              d: signed(diff(end, start)),
            })}
            tone="blocked"
            help={t(
              'All unarchived Must Have layers minus those accepted at the end of the last full week. Includes layers waiting for review.',
            )}
          />
          <Metric
            name={t('Scope change')}
            value={signed(diff(p.total, o.total))}
            note={t('Entered {n} · Left {m}', { n: number(p.entered), m: number(p.left) })}
            help={t(
              'Includes creation, archiving, restoration and priority changes. A layer can enter or leave more than once.',
            )}
          />
          <Metric
            name={t('Change in accepted layers')}
            value={signed(diff(p.done, o.done))}
            note={t('Accepted {n} · Reopened {m}', {
              n: number(p.accepted),
              m: number(p.reopened),
            })}
            tone="complete"
            help={t(
              'Acceptances minus invalidations, plus accepted layers entering and minus accepted layers leaving Must Have.',
            )}
          />
        </div>
        <div className="production-balance">
          <strong>{t('Whole period')}</strong> · {balance(p)}
        </div>
      </>
    );
  }
  const { period: p } = report;
  return (
    <>
      <div className="stat-row production-stats">
        <Metric
          name={t('Acceptances')}
          value={p.first === null || p.repeat === null ? '—' : p.first + p.repeat}
          note={t('First {n} · Repeat {m}', { n: number(p.first), m: number(p.repeat) })}
          tone="complete"
          help={t(
            'Every acceptance across all priorities, including later invalidated ones. Repeat acceptances are shown separately.',
          )}
        />
        <Metric
          name={t('Time to acceptance')}
          value={time(p.cycle.medianSeconds)}
          note={sample(p.cycle)}
          help={t(
            'From the last uninterrupted entry into Workboard scope to acceptance. Acceptances without an active scope are excluded.',
          )}
        />
        <Metric
          name={t('Review wait')}
          value={time(p.review.medianSeconds)}
          note={sample(p.review)}
          tone="progress"
          help={t(
            'From the last uninterrupted Ready for Review state to acceptance. Both durations include nights and weekends and can overlap.',
          )}
        />
      </div>
      {!!p.withoutScope && (
        <p className="production-exclusion small">
          {t('Acceptances without active Workboard scope: {n}. Excluded from time to acceptance.', {
            n: number(p.withoutScope),
          })}
        </p>
      )}
      {p.first === 0 && p.repeat === 0 && <p>{t('No acceptances in this period')}</p>}
    </>
  );
}
type ActiveReport = Extract<ProductionReport, { view: 'flow' | 'changes' }>;
export function Active({ report }: { report: ActiveReport }) {
  const [waiting, setWaiting] = useState(false);
  const [selected, select] = useState('');
  const flow = report.view === 'flow';
  const title = flow
    ? t('Now · Active and ready for review')
    : t('Now · Tasks added to active layers');
  const items = [...report.now];
  if (!flow)
    items.sort((a, b) => (b.createdSinceActivation ?? 0) - (a.createdSinceActivation ?? 0));
  else if (waiting)
    items.sort((a, b) =>
      a.readySince && b.readySince
        ? a.readySince.localeCompare(b.readySince)
        : Number(!!b.readySince) - Number(!!a.readySince),
    );
  const since = (date: string | null) =>
    date ? (
      <>
        {time((Date.parse(report.asOf) - Date.parse(date)) / 1000)}
        <br />
        <span className="muted small">{formatDateTime(date)}</span>
      </>
    ) : (
      '—'
    );
  const finalColumn = flow ? t('Waiting for review') : t('Added tasks');
  const toggle = useRef<HTMLButtonElement>(null);
  const chosen = items.find((i) => i.itemId === selected);
  return (
    <Panel title={title}>
      {!report.hasBoard && <span className="muted">{t('No active Workboard')}</span>}
      {flow && (
        <div className="row between">
          <details>
            <summary>{t('How is this calculated?')}</summary>
            <p>
              {t(
                'Age starts at the current scope entry. Waiting starts when all tasks are complete, even off the board. A rejection comment alone does not reset the clock.',
              )}
            </p>
          </details>
          <select
            aria-label={t('Sort by')}
            value={waiting ? 'review' : 'age'}
            onChange={(e) => setWaiting(e.target.value === 'review')}
          >
            <option value="age">{t('Longest in scope')}</option>
            <option value="review">{t('Longest waiting')}</option>
          </select>
        </div>
      )}
      {items.length ? (
        <div className="production-list">
          <ScrollableTable label={title}>
            <thead>
              <tr>
                <th>{t('Layer')}</th>
                <th>{t('Priority')}</th>
                <th>{t('State')}</th>
                <th>{t('Time in scope')}</th>
                <th>{finalColumn}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <Fragment key={i.itemId}>
                  <tr>
                    <td>
                      <Link to={'../breakdown/' + i.itemId}>{i.title}</Link>
                    </td>
                    <td data-label={t('Priority')}>{t(CATEGORY_LABELS[i.category])}</td>
                    <td data-label={t('State')}>{t(STATE_LABELS[i.state])}</td>
                    <td data-label={t('Time in scope')}>
                      {i.inScope ? since(i.activeSince) : t('Off the board')}
                    </td>
                    <td data-label={finalColumn}>
                      {flow ? (
                        since(i.readySince)
                      ) : i.createdSinceActivation ? (
                        <button
                          ref={i === chosen ? toggle : undefined}
                          aria-expanded={i === chosen}
                          aria-controls={i === chosen ? 'added-tasks' : undefined}
                          onClick={() => select(i === chosen ? '' : i.itemId)}
                        >
                          {signed(i.createdSinceActivation)} · {t('Details')}
                        </button>
                      ) : (
                        number(i.createdSinceActivation)
                      )}
                    </td>
                  </tr>
                  {!flow && i === chosen && (
                    <tr className="production-added">
                      <td colSpan={5} id="added-tasks">
                        <div className="row between">
                          <strong>{i.title}</strong>
                          <button
                            className="link"
                            onClick={() => {
                              toggle.current?.focus();
                              select('');
                            }}
                          >
                            {t('Close details')}
                          </button>
                        </div>
                        <Details metrics={['added_now']} itemId={i.itemId} report={report} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </ScrollableTable>
        </div>
      ) : (
        <span className="muted">{t('No matching records')}</span>
      )}
    </Panel>
  );
}
function share(c: ProductionChanges) {
  const all = c.inScope !== null && c.outOfScope !== null ? c.inScope + c.outOfScope : null;
  return { all, rate: all && c.outOfScope !== null ? (100 * c.outOfScope) / all : null };
}
export function Changes({ report }: { report: Extract<ProductionReport, { view: 'changes' }> }) {
  const [expanded, setExpanded] = useState(false);
  const { period: p } = report,
    { all, rate } = share(p);
  const title = t('Workboard completions');
  return (
    <>
      <div className="stat-row production-stats">
        <Metric
          name={t('Reopened after acceptance')}
          value={number(p.reopenedItems)}
          note={t('Invalidations {n}', { n: number(p.invalidations) })}
          help={t(
            'Distinct layers with at least one invalidated acceptance in the period. Rejecting a review before acceptance does not count.',
          )}
        />
        <Metric
          name={t('Out of scope')}
          tone="overdue"
          value={rate === null ? '—' : number(rate) + '%'}
          note={t('{n} of {total} known board completions', {
            n: number(p.outOfScope),
            total: number(all),
          })}
          help={t(
            'Completions outside scope divided by known Workboard completions. A task completed again counts again. This measures events, not effort.',
          )}
        />
        <Metric
          name={t('Now · Added tasks')}
          tone="progress"
          value={
            report.now.some((i) => i.createdSinceActivation === null)
              ? '—'
              : report.now.reduce((n, i) => n + (i.createdSinceActivation ?? 0), 0)
          }
          note={t('Since current scope entries')}
          help={t(
            'New tasks created in active layers since entry, even if later moved or deleted. Restores and transfers into a layer do not count.',
          )}
        />
      </div>
      <Active report={report} />
      <Panel title={title}>
        <div className="row between">
          <span>
            {t('Out of scope')} <b>{number(p.outOfScope)}</b>
          </span>
          <span>
            {t('In scope')} <b>{number(p.inScope)}</b>
          </span>
        </div>
        {rate !== null && (
          <div className="production-share">
            <div style={{ width: rate + '%' }} />
          </div>
        )}
        <p className="small muted">
          {t('Off the board')} {number(p.offBoard)} · {t('Unknown scope')} {number(p.unknown)}
        </p>
        <details>
          <summary>{t('Weekly breakdown')}</summary>
          <ScrollableTable label={title}>
            <thead>
              <tr>
                {[
                  t('Week'),
                  t('Invalidated acceptances'),
                  t('In scope'),
                  t('Out of scope'),
                  t('Off the board'),
                  t('Unknown scope'),
                ].map((name) => (
                  <th key={name}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.weeks.map(({ week, values: v }) => (
                <tr key={week}>
                  <td>{weekRange(week)}</td>
                  {[v.invalidations, v.inScope, v.outOfScope, v.offBoard, v.unknown].map((x, i) => (
                    <td key={i}>{number(x)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </ScrollableTable>
        </details>
        <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
          <summary>{t('Explore records')}</summary>
          {expanded && (
            <Details
              report={report}
              metrics={['invalidations', 'out_of_scope', 'in_scope', 'off_board', 'unknown']}
            />
          )}
        </details>
      </Panel>
    </>
  );
}
