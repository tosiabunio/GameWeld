import { useLocalDay } from '../localDay.tsx';
import {
  CATEGORY_LABELS,
  PRODUCTION_VIEWS,
  MOSCOW_CATEGORIES,
  STATE_LABELS,
  TASK_CATEGORIES,
  TASK_CATEGORY_LABELS,
  type MoscowCategory,
  type OverviewItem,
  type ProjectOverview,
  type ProductionRow,
  type TaskProgress,
} from '@gameweld/domain';
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api.ts';
import { CardIcon } from '../components/CardIcon.tsx';
import { ScrollableTable } from '../components/ScrollableTable.tsx';
import { t, tp } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { bandedTreemap, type Rect } from '../treemap.ts';
import { useProject } from './ProjectPage.tsx';

const EMPTY: TaskProgress = {
  total: 0,
  completed: 0,
  inProgress: 0,
  toDo: 0,
  unplaced: 0,
  blocked: 0,
  overdue: 0,
  unassigned: 0,
};

function sum(progress: TaskProgress[]): TaskProgress {
  const total = { ...EMPTY };
  for (const p of progress)
    for (const key of Object.keys(total) as (keyof TaskProgress)[]) total[key] += p[key];
  return total;
}

const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

function itemSummary(items: OverviewItem[]) {
  const count = (state: OverviewItem['state']) => items.filter((i) => i.state === state).length;
  return t('{done} done · {review} ready for review · {open} open', {
    done: count('done'),
    review: count('ready_for_review'),
    open: count('open'),
  });
}

/**
 * The project at a glance: how many items and tasks there are and where they stand, how far each
 * priority and each kind of work is, and a map of the Backlog in which every item's area is its
 * number of tasks, its colour its priority (or Done, apart), and its fill how far its tasks are.
 */
const Production = lazy(() => import('./production/Production.tsx'));
export function OverviewPage() {
  const { project } = useProject();
  return <OverviewViews key={project.id + String(project.permissions['project.history'])} />;
}

function OverviewViews() {
  const { project } = useProject();
  const [params, setParams] = useSearchParams();
  const allowed = project.permissions['project.history'];
  // Keep the private scenario across Overview tabs, never across projects or access changes.
  const [chosen, choose] = useState(new Map<string, ProductionRow>());
  const [horizon, setHorizon] = useState(6);
  const view = allowed ? PRODUCTION_VIEWS.find((v) => v === params.get('view')) : undefined;
  const weeks = ['4', '8', '12'].includes(params.get('weeks') ?? '')
    ? Number(params.get('weeks'))
    : 8;
  const labels = {
    status: t('Project status'),
    scope: t('Scope'),
    flow: t('Flow'),
    changes: t('Changes'),
    pace: t('Content pace'),
  };
  const nav = allowed ? (
    <nav className="production-nav" aria-label={t('Overview views')}>
      {(['status', ...PRODUCTION_VIEWS] as const).map((v) => (
        <Link
          key={v}
          aria-current={(view ?? 'status') === v ? 'page' : undefined}
          to={{
            search:
              v === 'status'
                ? weeks === 8
                  ? ''
                  : '?weeks=' + weeks
                : '?view=' + v + '&weeks=' + weeks,
          }}
        >
          {labels[v]}
        </Link>
      ))}
    </nav>
  ) : null;
  if (!view) return <Status key={project.id} navigation={nav} />;
  return (
    <div className="overview" data-testid="overview">
      <header className="section-head">
        <div className="section-head-title">
          <h1>{t('Overview')}</h1>
        </div>
      </header>
      {nav}
      <Suspense fallback={<p className="muted">{t('Loading…')}</p>}>
        <Production
          key={project.id}
          chosen={chosen}
          choose={choose}
          horizon={horizon}
          setHorizon={setHorizon}
          view={view}
          weeks={weeks}
          setWeeks={(next) => setParams({ view, weeks: String(next) })}
        />
      </Suspense>
    </div>
  );
}

function Status({ navigation }: { navigation: React.ReactNode }) {
  const { project, dataVersion } = useProject();
  const today = useLocalDay();
  const [overview, setOverview] = useState<ProjectOverview | null>(null);
  const [error, setError] = useErrorMessage();

  // Like every page, it follows what happens, by whoever's hand.
  useEffect(() => {
    let active = true;
    api.overview(project.id, today).then(
      (o) => {
        if (!active) return;
        setOverview(o);
        setError(null);
      },
      (e: unknown) => {
        if (active) setError('Something went wrong', e);
      },
    );
    return () => {
      active = false;
    };
  }, [project.id, dataVersion, today, setError]);

  if (!overview)
    return error ? <p className="error">{error}</p> : <p className="muted">{t('Loading…')}</p>;

  const tasks = sum(overview.items.map((i) => i.tasks));
  const items = overview.items;

  return (
    <div className="overview" data-testid="overview">
      <header className="section-head">
        <div className="section-head-title">
          <h1>{t('Overview')}</h1>
          <p className="muted small">
            {t('{items} and {tasks}, not counting archived ones.', {
              items: `${items.length} ${tp(items.length, 'item')}`,
              tasks: `${tasks.total} ${tp(tasks.total, 'task')}`,
            })}
          </p>
        </div>
      </header>
      {navigation}
      <section className="stat-row" aria-label={t('Figures')}>
        <Stat
          icon="parent"
          label={t('Backlog items')}
          value={items.length}
          note={itemSummary(items)}
        />
        <Stat
          icon="complete"
          label={t('Tasks complete')}
          value={tasks.total ? `${percent(tasks.completed, tasks.total)}%` : '—'}
          note={
            tasks.total
              ? t('{done} of {total}', { done: tasks.completed, total: tasks.total })
              : t('No tasks yet')
          }
        />
        <Stat
          icon="progress"
          label={t('In progress')}
          value={tasks.inProgress}
          note={t('On a Workboard, past To Do')}
        />
        <Stat
          icon="waiting"
          label={t('Waiting')}
          value={tasks.toDo + tasks.unplaced}
          note={t('{todo} in To Do · {unplaced} on no board', {
            todo: tasks.toDo,
            unplaced: tasks.unplaced,
          })}
        />
      </section>
      <section className="overview-attention" aria-labelledby="needs-attention">
        <h2 id="needs-attention">{t('Needs attention')}</h2>
        <Stat
          icon="blocked"
          label={t('Blocked')}
          value={tasks.blocked}
          note={t('Flagged, not complete')}
        />
        <Stat
          icon="overdue"
          label={t('Overdue')}
          value={tasks.overdue}
          note={t('Past their date')}
        />
        <Stat
          icon="unassigned"
          label={t('Unassigned')}
          value={tasks.unassigned}
          note={t('Not complete, nobody on it')}
        />
      </section>

      <div className="overview-grid">
        <section className="panel" aria-labelledby="by-priority">
          <h2 id="by-priority">
            <CardIcon name="priority" size={16} />
            {t('By priority')}
          </h2>
          <ul className="progress-rows">
            {MOSCOW_CATEGORIES.map((category) => {
              const ofCategory = items.filter((i) => i.category === category);
              const p = sum(ofCategory.map((i) => i.tasks));
              return (
                <li
                  key={category}
                  className={`hue-${category}`}
                  data-testid={`priority-${category}`}
                >
                  <div className="progress-row-head">
                    <span className="swatch" aria-hidden="true" />
                    <strong>{t(CATEGORY_LABELS[category])}</strong>
                    <span className="priority-count">
                      {ofCategory.length}
                      <span className="sr-only"> {tp(ofCategory.length, 'item')}</span>
                    </span>
                    <ProgressResult progress={p} />
                  </div>
                  <Meter label={t(CATEGORY_LABELS[category])} part={p.completed} whole={p.total} />
                  <p className="muted small">{itemSummary(ofCategory)}</p>
                </li>
              );
            })}
          </ul>
        </section>
        <section className="panel" aria-labelledby="by-kind">
          <h2 id="by-kind">
            <CardIcon name="kinds" size={16} />
            {t('Tasks by kind')}
          </h2>
          <ul className="progress-rows">
            {TASK_CATEGORIES.map((category) => {
              const p = overview.tasksByCategory[category];
              return (
                <li key={category} className={`hue-${category}`} data-testid={`kind-${category}`}>
                  <div className="progress-row-head">
                    <CardIcon name={category} size={16} />
                    <strong>{t(TASK_CATEGORY_LABELS[category])}</strong>
                    <ProgressResult progress={p} />
                  </div>
                  <Meter
                    label={t(TASK_CATEGORY_LABELS[category])}
                    part={p.completed}
                    whole={p.total}
                  />
                  <p className="muted small">
                    {t('{done} complete · {progress} in progress · {waiting} waiting', {
                      done: p.completed,
                      progress: p.inProgress,
                      waiting: p.toDo + p.unplaced,
                    })}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <ProjectMap items={items} />
    </div>
  );
}

function Stat({
  icon,
  label,
  value,
  note,
}: {
  icon: 'parent' | 'complete' | 'progress' | 'waiting' | 'blocked' | 'overdue' | 'unassigned';
  label: string;
  value: number | string;
  note: string;
}) {
  const compact = icon === 'blocked' || icon === 'overdue' || icon === 'unassigned';
  return (
    <div className={`stat stat-${icon}`} title={compact ? note : undefined}>
      <span className="stat-label">
        <CardIcon name={icon} size={16} />
        {label}
      </span>
      <span className="stat-value">{value}</span>
      <span className={compact ? 'sr-only' : 'stat-note'}>{note}</span>
    </div>
  );
}

function ProgressResult({ progress: { completed, total } }: { progress: TaskProgress }) {
  return (
    <span className="progress-result">
      <span className="muted">{total ? `${completed} / ${total}` : t('No tasks yet')}</span>
      <b>{total ? `${percent(completed, total)}%` : '—'}</b>
    </span>
  );
}

/** How much of a whole is complete: the fill and its track are two steps of the row's hue. */
function Meter({ label, part, whole }: { label: string; part: number; whole: number }) {
  if (!whole) return <div className="meter" aria-hidden="true" />;
  return (
    <div
      className="meter"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={whole}
      aria-valuenow={part}
      aria-valuetext={t('{done} of {total} complete', { done: part, total: whole })}
    >
      <span style={{ width: `${percent(part, whole)}%` }} />
    </div>
  );
}

// The map ------------------------------------------------------------------------------------

/** Room between neighbours, between one priority's band and the next, and before what is done. */
const GAP = 2;
const BAND_GAP = 4;
const PART_GAP = 14;

/** Won't Have items will not change, so the map gives them no room. */
const MAPPED = MOSCOW_CATEGORIES.filter((category) => category !== 'wont');

const weigh = (item: OverviewItem) => ({ value: Math.max(1, item.tasks.total), data: item });
const tasksOf = (items: OverviewItem[]) => items.reduce((n, i) => n + i.tasks.total, 0);

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current!;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry!.contentRect.width)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const inset = (r: Rect, by: number): Rect => ({
  x: r.x + by,
  y: r.y + by,
  w: Math.max(0, r.w - 2 * by),
  h: Math.max(0, r.h - 2 * by),
});

function stateLabel(item: OverviewItem) {
  return t(STATE_LABELS[item.state]);
}

/** A description of an item on the map, for its tooltip and for screen readers. */
function describe(item: OverviewItem) {
  const p = item.tasks;
  if (p.total === 0) return t('No tasks yet');
  return [
    t('{done} of {total} complete', { done: p.completed, total: p.total }),
    p.inProgress && t('{n} in progress', { n: p.inProgress }),
    p.toDo + p.unplaced && t('{n} waiting', { n: p.toDo + p.unplaced }),
    p.blocked && t('{n} blocked', { n: p.blocked }),
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The work still to do in bands by priority, then what is accepted as Done, set apart at the end.
 * Both parts share one scale, so every area stays proportional to its tasks.
 */
function layout(
  open: { key: MoscowCategory; items: OverviewItem[] }[],
  done: OverviewItem[],
  rect: Rect,
) {
  const parts = bandedTreemap(
    [
      { key: 'open', items: open.flatMap((g) => g.items).map(weigh) },
      { key: 'done', items: done.map(weigh) },
    ],
    rect,
    PART_GAP,
  );
  return parts.flatMap((part) =>
    part.key === 'done'
      ? part.cells
      : bandedTreemap(
          open.map((g) => ({ key: g.key, items: g.items.map(weigh) })),
          part.band,
          BAND_GAP,
        ).flatMap((band) => band.cells),
  );
}

/**
 * Every Backlog item but the Won't Have ones as a rectangle whose area is its number of tasks (an
 * item without tasks as one). Open items stand in bands by priority, in the priority's hue, their fill
 * rising with the share of their tasks complete, pale below, strong above, as on the meters; a full
 * item waiting for review carries an hourglass. Accepted items leave their priority for a part of
 * their own at the end, in the colour of Done, with a tick.
 */
function ProjectMap({ items }: { items: OverviewItem[] }) {
  const [frame, width] = useWidth();
  const [hover, setHover] = useState<{ item: OverviewItem; x: number; y: number } | null>(null);
  const wide = width >= 700;
  const height = Math.round(
    // On a narrow screen the bands stack, and each needs height for its labels.
    wide ? Math.min(560, Math.max(340, width * 0.42)) : Math.min(960, Math.max(480, width * 1.7)),
  );

  const mapped = items.filter((i) => i.category !== 'wont');
  const open = MAPPED.map((category) => ({
    key: category,
    items: mapped.filter((i) => i.category === category && i.state !== 'done'),
  }));
  const done = mapped.filter((i) => i.state === 'done');
  const cells = width > 0 ? layout(open, done, { x: 0, y: 0, w: width, h: height }) : [];

  return (
    <section className="panel project-map" aria-labelledby="project-map">
      <div className="map-head">
        <h2 id="project-map">
          <CardIcon name="map" size={16} />
          {t('Project map')}
        </h2>
        <details>
          <summary>{t('How to read the map')}</summary>
          <p className="muted small">
            {t(
              "Every Backlog item but the Won't Have ones, its area the number of its tasks. Open items take their priority's colour, the strong part the share of their tasks complete; items accepted as Done stand apart, at the end.",
            )}
          </p>
        </details>
      </div>
      <ul className="map-legend" aria-label={t('Legend')}>
        {open.map(({ key, items: ofCategory }) => (
          <li key={key} className={`hue-${key}`}>
            <span className="swatch" aria-hidden="true" />
            {t(CATEGORY_LABELS[key])}{' '}
            <span className="muted">
              {tasksOf(ofCategory)} {tp(tasksOf(ofCategory), 'task')}
            </span>
          </li>
        ))}
        <li className="hue-done">
          <span className="swatch" aria-hidden="true" />
          {t('Accepted as Done')}{' '}
          <span className="muted">
            {tasksOf(done)} {tp(tasksOf(done), 'task')}
          </span>
        </li>
        <li className="map-key" data-key="waiting">
          <span className="swatch" aria-hidden="true" />
          {t('Tasks not complete')}
        </li>
        <li className="map-key" data-key="complete">
          <span className="swatch" aria-hidden="true" />
          {t('Tasks complete')}
        </li>
        <li className="map-key" data-key="review">
          <span className="map-mark review" aria-hidden="true" />
          {t('Ready for Review')}
        </li>
      </ul>

      <div
        ref={frame}
        className="map-frame"
        style={{ height: mapped.length ? height : undefined }}
        data-testid="project-map"
        onPointerLeave={() => setHover(null)}
      >
        {mapped.length === 0 && (
          <p className="muted">{t("No items to map yet: Won't Have ones are left out.")}</p>
        )}
        {cells.map((cell) => {
          const item = cell.data;
          const r = inset(cell, GAP / 2);
          const labelled = r.w >= 64 && r.h >= 34;
          const marked = item.state !== 'open' && r.w >= 22 && r.h >= 22;
          const withMeta = labelled && r.h >= 54;
          const lines = Math.max(1, Math.floor((r.h - 12) / 16) - (withMeta ? 1 : 0));
          const style = {
            left: r.x,
            top: r.y,
            width: r.w,
            height: r.h,
            '--done':
              item.state === 'done'
                ? '100%'
                : `${percent(item.tasks.completed, item.tasks.total)}%`,
          } as CSSProperties;
          return (
            <Link
              key={item.id}
              to={`../breakdown/${item.id}`}
              className={`map-cell hue-${item.state === 'done' ? 'done' : item.category} state-${
                item.state
              }${item.tasks.total === 0 && item.state !== 'done' ? ' empty' : ''}${
                marked ? ' marked' : ''
              }`}
              style={style}
              data-testid="map-cell"
              data-tasks={item.tasks.total}
              aria-label={`${item.title}: ${t(CATEGORY_LABELS[item.category])}, ${stateLabel(item)}. ${describe(item)}`}
              onPointerMove={(e) => {
                const box = frame.current!.getBoundingClientRect();
                setHover({ item, x: e.clientX - box.left, y: e.clientY - box.top });
              }}
              onFocus={() => setHover({ item, x: r.x + r.w / 2, y: r.y + r.h })}
              onBlur={() => setHover(null)}
            >
              {labelled && (
                <>
                  <span className="map-title" style={{ WebkitLineClamp: lines }}>
                    {item.title}
                  </span>
                  {withMeta && (
                    <span className="map-meta">
                      {item.tasks.total
                        ? `${item.tasks.completed}/${item.tasks.total}`
                        : t('No tasks yet')}
                    </span>
                  )}
                </>
              )}
              {marked && item.state === 'done' && (
                <span className="map-mark" aria-hidden="true">
                  ✓
                </span>
              )}
              {marked && item.state === 'ready_for_review' && (
                <span className="map-mark review" aria-hidden="true" />
              )}
            </Link>
          );
        })}
        {hover && <MapTooltip {...hover} width={width} height={height} />}
      </div>

      <details className="map-table">
        <summary>{t('Show the map as a table')}</summary>
        <ScrollableTable label={t('Project map')}>
          <thead>
            <tr>
              <th>{t('Item')}</th>
              <th>{t('Priority')}</th>
              <th>{t('State')}</th>
              <th className="number">{t('Tasks')}</th>
              <th className="number">{t('Complete')}</th>
              <th className="number">{t('In progress')}</th>
              <th className="number">{t('Waiting')}</th>
              <th className="number">{t('Blocked')}</th>
            </tr>
          </thead>
          <tbody>
            {[...open.flatMap((g) => g.items), ...done].map((item) => (
              <tr key={item.id}>
                <td>
                  <Link to={`../breakdown/${item.id}`}>{item.title}</Link>
                </td>
                <td>{t(CATEGORY_LABELS[item.category])}</td>
                <td>{stateLabel(item)}</td>
                <td className="number">{item.tasks.total}</td>
                <td className="number">{item.tasks.completed}</td>
                <td className="number">{item.tasks.inProgress}</td>
                <td className="number">{item.tasks.toDo + item.tasks.unplaced}</td>
                <td className="number">{item.tasks.blocked}</td>
              </tr>
            ))}
          </tbody>
        </ScrollableTable>
      </details>
    </section>
  );
}

/** What the map says about one item, kept inside the map wherever the pointer is. */
function MapTooltip({
  item,
  x,
  y,
  width,
  height,
}: {
  item: OverviewItem;
  x: number;
  y: number;
  width: number;
  height: number;
}) {
  const left = Math.min(Math.max(8, x + 12), Math.max(8, width - 248));
  const top = y + 16 + 110 > height ? Math.max(8, y - 120) : y + 16;
  return (
    <div className="map-tooltip" role="tooltip" style={{ left, top }} data-testid="map-tooltip">
      <strong>{item.title}</strong>
      <span className="muted small">
        {t(CATEGORY_LABELS[item.category])} · {stateLabel(item)}
        {item.onBoard ? ` · ${t('on the Workboard')}` : ''}
      </span>
      <span className="small">{describe(item)}</span>
    </div>
  );
}
