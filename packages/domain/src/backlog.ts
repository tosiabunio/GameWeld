import type { Attachment, Comment, Dependency } from './collab.ts';
import type { TaskCategory } from './tasks.ts';
/** Backlog vocabulary from specification Section 6. */

export const MOSCOW_CATEGORIES = ['must', 'should', 'could', 'wont'] as const;
export type MoscowCategory = (typeof MOSCOW_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<MoscowCategory, string> = {
  must: 'Must Have',
  should: 'Should Have',
  could: 'Could Have',
  wont: "Won't Have",
};

export const ITEM_STATES = ['open', 'ready_for_review', 'done'] as const;
export type ItemState = (typeof ITEM_STATES)[number];

export const STATE_LABELS: Record<ItemState, string> = {
  open: 'Open',
  ready_for_review: 'Ready for Review',
  done: 'Done',
};

/** The six Backlog lanes: four planning categories for open items, then the two lifecycle lanes. */
export type BacklogLane = MoscowCategory | 'ready_for_review' | 'done';
export const BACKLOG_LANES: readonly BacklogLane[] = [
  ...MOSCOW_CATEGORIES,
  'ready_for_review',
  'done',
];
export const LANE_LABELS: Record<BacklogLane, string> = {
  ...CATEGORY_LABELS,
  ...STATE_LABELS,
} as Record<BacklogLane, string>;

export function laneOf(item: { category: MoscowCategory; state: ItemState }): BacklogLane {
  return item.state === 'open' ? item.category : item.state;
}

export interface TaskCounts {
  total: number;
  completed: number;
}

export interface TaskFacet {
  assigneeId: string | null;
  category: TaskCategory;
}

export interface BacklogItem {
  id: string;
  projectId: string;
  title: string;
  description: string;
  category: MoscowCategory;
  rank: string;
  state: ItemState;
  archived: boolean;
  version: number;
  taskCounts: TaskCounts;
  /**
   * Who the item's tasks are assigned to and of what kind they are, one entry per distinct pair
   * among its tasks that are not deleted, finished or not. The Backlog filters by them: an item
   * has no assignee or kind of its own.
   */
  taskFacets: TaskFacet[];
  /** The active Workboard whose scope includes this item, if any (the "board badge"). */
  activeBoard: { id: string; name: string } | null;
  /** Attachment id of the cover image, if one is set. */
  coverAttachmentId: string | null;
  /** When the item was accepted as Done, from its current acceptance; null unless it is Done. */
  acceptedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ItemLink {
  id: string;
  url: string;
  label: string;
}

/** Section 11: an explicit acceptance. Invalidated ones stay in history (D4). */
export interface Acceptance {
  id: string;
  acceptedBy: { id: string; displayName: string };
  acceptedAt: string;
  note: string;
  invalidatedAt: string | null;
  invalidatedReason: string | null;
}

/** Item comments share the shape of task comments. */
export type ItemComment = Comment;

export interface BacklogItemDetail extends BacklogItem {
  links: ItemLink[];
  attachments: Attachment[];
  /** Items this one depends on, and items that depend on it (D9, informational). */
  dependsOn: Dependency[];
  dependents: Dependency[];
  /** The current acceptance while the item is Done, otherwise null. */
  acceptance: Acceptance | null;
  acceptanceHistory: Acceptance[];
  comments: ItemComment[];
}

export interface AcceptItemInput {
  note?: string;
}

export interface RejectItemInput {
  note: string;
}

export interface AddCommentInput {
  body: string;
}

export interface CreateItemInput {
  title: string;
  description?: string;
  category: MoscowCategory;
}

export interface UpdateItemInput {
  version: number;
  title?: string;
  description?: string;
  archived?: boolean;
  /** An image attachment of this item, or null to clear the cover. */
  coverAttachmentId?: string | null;
}

/**
 * Reorder or recategorize. The item is placed between `afterId` and `beforeId` within the
 * target category's open items; omitting both appends at the end.
 */
export interface MoveItemInput {
  category: MoscowCategory;
  afterId?: string | null;
  beforeId?: string | null;
}

export interface AddLinkInput {
  url: string;
  label?: string;
}

/** Complete counts and one page of matching, accepted items, newest first. */
export interface DonePage {
  total: number;
  matched: number;
  items: BacklogItem[];
  next: { beforeAt: string; beforeId: string } | null;
}
