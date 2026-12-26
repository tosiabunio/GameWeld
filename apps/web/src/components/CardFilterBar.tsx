import {
  TASK_CATEGORIES,
  TASK_CATEGORY_LABELS,
  type ProjectMember,
  type TaskCategory,
} from '@gameweld/domain';
import { useRef, type ReactNode } from 'react';
import { backlogFiltersOn, boardFiltersOn, UNASSIGNED, useCardFilters } from '../cardFilters.ts';
import { t } from '../i18n/index.ts';
import { ActionMenu } from './ActionMenu.tsx';
import { Avatar } from './Brand.tsx';
import { CardIcon } from './CardIcon.tsx';

function FilterField({
  label,
  icon,
  value,
  onChange,
  children,
}: {
  label: string;
  icon: ReactNode;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label>
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={value ? 'set' : ''}
      >
        {children}
      </select>
      <span className="field-icon">{icon}</span>
      <span className="field-arrow">
        <CardIcon name="down" />
      </span>
    </label>
  );
}

/**
 * Search and filters for the Backlog's and the Workboard's cards, each behind an icon beside the
 * Display menu, so the top of the page stays quiet until they are wanted. The search field comes
 * out beside its icon; the filter icon counts the filters that are on.
 */
export function CardFilterControls({
  projectId,
  people,
  boardItems,
  labels = [],
}: {
  projectId: string;
  people: Pick<ProjectMember, 'userId' | 'displayName' | 'avatarUrl'>[];
  /** The Workboard passes the backlog items its cards belong to, and gets its own filters. */
  boardItems?: { id: string; title: string }[];
  /** The project's labels, for the Workboard's label filter. */
  labels?: { id: string; name: string }[];
}) {
  const [filters, change] = useCardFilters(projectId);
  const closeButton = useRef<HTMLButtonElement>(null);
  const assignee = people.find((person) => person.userId === filters.assignee);
  // Only reset the filters counted here. Keep the title search and any board-only choices
  // when clearing the Backlog panel.
  function clearPanel() {
    change({
      assignee: '',
      type: '',
      ...(boardItems && { itemId: '', label: '', blocked: false, outOfScope: false }),
    });
    closeButton.current?.focus();
  }
  const on =
    Number(filters.assignee !== '') +
    Number(filters.type !== '') +
    (boardItems
      ? Number(filters.itemId !== '') +
        Number(filters.outOfScope) +
        Number(filters.label !== '') +
        Number(filters.blocked)
      : 0);
  const searching = filters.searchOpen || filters.text.trim() !== '';
  return (
    <>
      {searching && (
        <input
          type="search"
          role="searchbox"
          className="header-search"
          value={filters.text}
          onChange={(e) => change({ text: e.target.value })}
          onKeyDown={(e) => e.key === 'Escape' && change({ searchOpen: false, text: '' })}
          placeholder={t('Search titles…')}
          aria-label={t('Search titles')}
          autoFocus
        />
      )}
      <button
        type="button"
        className={`quiet icon-button${searching ? ' on' : ''}`}
        aria-label={searching ? t('Close search') : t('Search titles')}
        aria-expanded={searching}
        title={searching ? t('Close search') : t('Search titles')}
        // Closing the search also drops its text: text nobody can see must not go on filtering.
        onClick={() => change(searching ? { searchOpen: false, text: '' } : { searchOpen: true })}
      >
        <CardIcon name="search" size={16} />
      </button>
      <ActionMenu
        label={t('Filters')}
        popoverClassName="options-popover filter-popover"
        triggerClassName={`quiet icon-button${on > 0 ? ' on' : ''}`}
        triggerContent={
          <>
            <CardIcon name="filter" size={16} />
            {on > 0 && <span className="icon-count">{on}</span>}
          </>
        }
      >
        <div className="options-head">
          <CardIcon name="filter" size={19} />
          <h2>{t('Filters')}</h2>
          {on > 0 && (
            <>
              <span className="total">{on}</span>
              <button type="button" className="link reset" onClick={clearPanel}>
                <CardIcon name="clear" />
                {t('Clear')}
              </button>
            </>
          )}
          <button
            type="button"
            ref={closeButton}
            className="quiet dismiss"
            aria-label={t('Close')}
            data-close-menu
          >
            <CardIcon name="close" size={18} />
          </button>
        </div>
        <div className="filter-menu">
          <FilterField
            label={t('Assignee')}
            icon={
              assignee ? (
                <Avatar
                  key={assignee.userId}
                  name={assignee.displayName}
                  url={assignee.avatarUrl}
                  size={20}
                />
              ) : (
                <CardIcon
                  name={filters.assignee === UNASSIGNED ? 'unassigned' : 'person'}
                  size={16}
                />
              )
            }
            value={filters.assignee}
            onChange={(value) => change({ assignee: value })}
          >
            <option value="">{t('Anyone')}</option>
            <option value={UNASSIGNED}>{t('Unassigned')}</option>
            {people.map((p) => (
              <option key={p.userId} value={p.userId}>
                {p.displayName}
              </option>
            ))}
          </FilterField>
          <FilterField
            label={t('Type')}
            icon={<CardIcon name={filters.type || 'kinds'} size={16} />}
            value={filters.type}
            onChange={(value) => change({ type: value as TaskCategory | '' })}
          >
            <option value="">{t('Any type')}</option>
            {TASK_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(TASK_CATEGORY_LABELS[c])}
              </option>
            ))}
          </FilterField>
          {boardItems && labels.length > 0 && (
            <FilterField
              label={t('Label')}
              icon={<CardIcon name="tag" size={16} />}
              value={filters.label}
              onChange={(value) => change({ label: value })}
            >
              <option value="">{t('Any label')}</option>
              {labels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </FilterField>
          )}
          {boardItems && (
            <FilterField
              label={t('Backlog item')}
              icon={<CardIcon name="parent" size={16} />}
              value={filters.itemId}
              onChange={(value) => change({ itemId: value })}
            >
              <option value="">{t('Any item')}</option>
              {boardItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </FilterField>
          )}
        </div>
        {boardItems && (
          <div className="filter-flags">
            <label className="menu-check">
              <CardIcon name="blocked" size={16} />
              <input
                type="checkbox"
                checked={filters.blocked}
                onChange={(e) => change({ blocked: e.target.checked })}
              />
              {t('Blocked only')}
            </label>
            <label className="menu-check">
              <CardIcon name="external" size={16} />
              <input
                type="checkbox"
                checked={filters.outOfScope}
                onChange={(e) => change({ outOfScope: e.target.checked })}
              />
              {t('Out of scope only')}
            </label>
          </div>
        )}
        <p className="menu-note">
          <CardIcon name="info" size={15} />
          {t('Only you see these filters. Reloading the page clears them.')}
        </p>
      </ActionMenu>
    </>
  );
}

/**
 * The line above the lanes. It is there only while the search or a filter hides cards: whenever
 * some are hidden, it says how many show and offers the way back to all of them.
 */
export function CardFilterRow({
  projectId,
  board,
  shown,
  total,
  noun,
}: {
  projectId: string;
  /** On the Workboard, which has two filters more than the Backlog. */
  board: boolean;
  shown: number;
  total: number;
  noun: string;
}) {
  const [filters, change] = useCardFilters(projectId);
  const active = board ? boardFiltersOn(filters) : backlogFiltersOn(filters);
  if (!active) return null;
  return (
    <p className="card-filters" role="status" data-testid="card-filters">
      <span>
        {t('Showing {shown} of {total} {noun}. Reordering is off while filtering.', {
          shown,
          total,
          noun,
        })}
      </span>
      <button type="button" className="link" onClick={() => change(null)}>
        {t('Clear filters')}
      </button>
    </p>
  );
}
