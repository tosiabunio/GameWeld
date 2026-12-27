import type { ItemState, MoscowCategory } from './backlog.ts';
import type { TaskCategory } from './tasks.ts';

/** The project at a glance: how far its items and tasks are. */

/**
 * Where a set of tasks stands. Every task that is not complete is in exactly one of `inProgress`
 * (on a Workboard past its To Do column), `toDo` (in a To Do column), or `unplaced` (on no board);
 * `blocked`, `overdue`, and `unassigned` count unfinished tasks and overlap with those.
 */
export interface TaskProgress {
  total: number;
  completed: number;
  inProgress: number;
  toDo: number;
  unplaced: number;
  blocked: number;
  /** With a date before today. */
  overdue: number;
  unassigned: number;
}

export interface OverviewItem {
  id: string;
  title: string;
  category: MoscowCategory;
  state: ItemState;
  /** In the active Workboard's scope. */
  onBoard: boolean;
  tasks: TaskProgress;
}

export interface ProjectOverview {
  /** Every item that is not archived, in Backlog order: by category, then by place. */
  items: OverviewItem[];
  /** The same tasks again, by their category. */
  tasksByCategory: Record<TaskCategory, TaskProgress>;
}

export const PRODUCTION_VIEWS = ['scope', 'flow', 'changes', 'pace'] as const;
export type ProductionView = (typeof PRODUCTION_VIEWS)[number];
export const PRODUCTION_METRICS = [
  'must_enter',
  'must_leave',
  'must_accept',
  'must_reopen',
  'first',
  'repeat',
  'cycle',
  'review',
  'added_now',
  'invalidations',
  'in_scope',
  'out_of_scope',
  'off_board',
  'unknown',
  'pace_candidates',
] as const;
export type ProductionMetric = (typeof PRODUCTION_METRICS)[number];
export const GAP_REASONS = [
  'before_project',
  'import',
  'missing_event',
  'unknown_scope',
  'bad_order',
] as const;
export type ProductionGap = {
  metric: string;
  week: string | null;
  reason: (typeof GAP_REASONS)[number];
};
export type ProductionDuration = { medianSeconds: number | null; n: number; missing: number };
type Count = number | null;
export interface MustScope {
  total: Count;
  done: Count;
  entered: Count;
  left: Count;
  enteredDone: Count;
  leftDone: Count;
  accepted: Count;
  reopened: Count;
}
export interface ProductionFlow {
  first: Count;
  repeat: Count;
  withoutScope: Count;
  cycle: ProductionDuration;
  review: ProductionDuration;
}
export interface ProductionChanges {
  reopenedItems: Count;
  invalidations: Count;
  inScope: Count;
  outOfScope: Count;
  offBoard: Count;
  unknown: Count;
}
export interface ProductionItem {
  itemId: string;
  title: string;
  category: MoscowCategory;
  state: ItemState;
  inScope: boolean;
  activeSince: string | null;
  readySince: string | null;
  createdSinceActivation: Count;
}
export interface ProductionRow {
  id: string;
  metric: ProductionMetric;
  at: string;
  itemId: string | null;
  title: string | null;
  archived: boolean;
  taskId?: string | undefined;
  taskTitle?: string | undefined;
  before?: string | undefined;
  after?: string | undefined;
  durationSeconds?: number | undefined;
  acceptanceNo?: number | undefined;
}
export interface ProductionDetails {
  asOf: string;
  nextCursor: string | null;
  total: number;
  rows: ProductionRow[];
}
type Series<T> = { period: T; weeks: Array<{ week: string; values: T }> };
export type ProductionReport = {
  asOf: string;
  tz: string;
  from: string;
  to: string;
  weeksRequested: number;
  gaps: ProductionGap[];
} & (
  | ({ view: 'scope'; opening: { total: Count; done: Count } } & Series<MustScope>)
  | ({ view: 'flow'; now: ProductionItem[]; hasBoard: boolean } & Series<ProductionFlow>)
  | ({ view: 'changes'; now: ProductionItem[]; hasBoard: boolean } & Series<ProductionChanges>)
  | { view: 'pace'; completeWeeks: number; candidates: ProductionDetails }
);
