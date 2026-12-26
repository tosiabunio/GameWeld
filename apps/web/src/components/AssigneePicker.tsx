import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import { searchText } from '../searchText.ts';
import { useCurrentUser } from '../session.tsx';
import { ActionMenu, type ActionMenuHandle } from './ActionMenu.tsx';
import { BoardActionHeader } from './BoardActions.tsx';
import { Avatar, NobodyAvatar } from './Brand.tsx';
import { CardIcon } from './CardIcon.tsx';

type Person = { displayName: string; avatarUrl: string | null };
type Member = Person & { userId: string };

export function AssigneePicker({
  assignee,
  people,
  taskTitle,
  showName = false,
  field = false,
  disabled = false,
  onAssign,
}: {
  assignee: (Person & { id: string }) | null;
  people: Member[];
  taskTitle: string;
  showName?: boolean;
  field?: boolean;
  disabled?: boolean;
  onAssign?: ((userId: string | null) => Promise<unknown>) | undefined;
}) {
  const menu = useRef<ActionMenuHandle>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const label = assignee
    ? t('Assigned to {name}', { name: assignee.displayName })
    : t('Unassigned');
  const triggerClassName = field ? 'assignee-field' : 'assignee';
  const testId = field ? 'task-assignee' : 'card-assignee';
  const face = field ? (
    <>
      {assignee ? (
        <Avatar name={assignee.displayName} url={assignee.avatarUrl} size={26} />
      ) : (
        <CardIcon name="unassigned" size={18} />
      )}
      <span className="assignee-name">{assignee?.displayName ?? t('Unassigned')}</span>
      {onAssign && <CardIcon name="down" />}
    </>
  ) : (
    <>
      {showName && (
        <span className="assignee-name">{assignee?.displayName ?? t('Unassigned')}</span>
      )}
      {assignee ? (
        <Avatar name={assignee.displayName} url={assignee.avatarUrl} size={24} />
      ) : showName ? (
        <span className="avatar nobody" aria-hidden="true">
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          >
            <circle cx="8" cy="5" r="2.5" />
            <path d="M3 13a5 4 0 0 1 10 0" />
          </svg>
        </span>
      ) : (
        <NobodyAvatar size={24} />
      )}
    </>
  );

  async function pick(userId: string | null) {
    menu.current?.close();
    if (!onAssign || busy || disabled || userId === (assignee?.id ?? null)) return;
    setBusy(true);
    try {
      await onAssign(userId);
    } finally {
      setBusy(false);
    }
  }
  if (!onAssign)
    return (
      <span
        className={triggerClassName}
        role="img"
        aria-label={label}
        title={label}
        data-testid={testId}
      >
        {face}
      </span>
    );

  return (
    <ActionMenu
      ref={menu}
      flip
      triggerClassName={triggerClassName}
      triggerContent={face}
      triggerProps={{
        title: t('{label}. Click to change.', { label }),
        disabled: disabled || busy,
        'aria-haspopup': 'menu',
        'data-testid': testId,
      }}
      label={t('Assignee of {task}: {name}', {
        task: taskTitle,
        name: assignee?.displayName ?? t('nobody'),
      })}
      popoverClassName="assign-panel board-actions options-popover"
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
    >
      {open && (
        <AssigneeChoices
          title={taskTitle}
          people={people}
          selected={assignee?.id ?? null}
          onPick={(id) => void pick(id)}
          onClose={() => menu.current?.close()}
        />
      )}
    </ActionMenu>
  );
}

function AssigneeChoices({
  title,
  people,
  selected,
  onPick,
  onClose,
}: {
  title: string;
  people: Member[];
  selected: string | null;
  onPick: (id: string | null) => void;
  onClose: () => void;
}) {
  const me = useCurrentUser();
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const term = searchText(query.trim());
  const matches = term
    ? people.filter((person) => searchText(person.displayName).includes(term))
    : people;
  const tabStop = matches.some((member) => member.userId === selected)
    ? selected
    : term
      ? matches[0]?.userId
      : null;
  const choices = () =>
    Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
  useLayoutEffect(() => {
    const items = choices();
    (items.find((item) => item.getAttribute('aria-checked') === 'true') ?? items[0])?.focus();
  }, []);

  function clear() {
    setQuery('');
    search.current?.focus();
  }

  function keys(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    const items = choices();
    const at = items.findIndex((item) => item === event.target);
    const input = event.target === search.current;
    if (event.key === 'Escape') onClose();
    else if (event.key === 'ArrowDown' && items.length) items[(at + 1) % items.length]?.focus();
    else if (event.key === 'ArrowUp' && items.length)
      items[at < 0 ? items.length - 1 : (at + items.length - 1) % items.length]?.focus();
    else if (input && event.key === 'Enter') {
      // Enter on a blank search must never remove the current assignment.
      if (term && items.length === 1) items[0]?.click();
      else items[0]?.focus();
    } else if (at >= 0 && event.key === 'Home') items[0]?.focus();
    else if (at >= 0 && event.key === 'End') items.at(-1)?.focus();
    else if (at >= 0 && event.key === 'Tab' && event.shiftKey) search.current?.focus();
    else if (at >= 0 && event.key === 'Tab') onClose();
    else if (
      at >= 0 &&
      event.key.length === 1 &&
      event.key !== ' ' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      setQuery(query + event.key);
      search.current?.focus();
    } else return;
    event.preventDefault();
  }

  function choice(id: string | null, name: string, avatar: ReactNode) {
    const checked = selected === id;
    return (
      <button
        key={id ?? 'nobody'}
        type="button"
        className="assignee-choice"
        role="menuitemradio"
        aria-checked={checked}
        aria-label={name}
        tabIndex={id === tabStop ? 0 : -1}
        onClick={() => onPick(id)}
      >
        {avatar}
        <span className="display-name">{name}</span>
        {id === me.id && <span className="you">{t('You')}</span>}
        {checked && (
          <span className="symbol check">
            <CardIcon name="done" size={16} />
          </span>
        )}
      </button>
    );
  }
  return (
    <div className="assignee-content" onKeyDown={keys}>
      <BoardActionHeader icon="person" title={t('Assign task')}>
        <span className="task-name" title={title}>
          {title}
        </span>
      </BoardActionHeader>
      <div className="find-person">
        <CardIcon name="search" size={16} />
        <input
          ref={search}
          type="text"
          role="searchbox"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={t('Search people')}
          placeholder={t('Search people…')}
        />
        {query && (
          <button className="quiet" type="button" aria-label={t('Clear search')} onClick={clear}>
            <CardIcon name="close" size={16} />
          </button>
        )}
      </div>
      <div
        ref={list}
        className="assignee-menu"
        role="menu"
        aria-label={t('Assign {task}', { task: title })}
      >
        {!term &&
          choice(
            null,
            t('Unassigned'),
            <span className="symbol nobody">
              <CardIcon name="unassigned" size={17} />
            </span>,
          )}
        <div className="team-caption" aria-live="polite">
          {term ? t('Search results') : t('Team')}
          <span className="amount">
            {term
              ? t('{count} of {total}', { count: matches.length, total: people.length })
              : people.length}
          </span>
        </div>
        <div className="people">
          {matches.map((person) =>
            choice(
              person.userId,
              person.displayName,
              <Avatar name={person.displayName} url={person.avatarUrl} size={28} />,
            ),
          )}
        </div>
      </div>
      {matches.length === 0 && (
        <div className="no-matches">
          <CardIcon name="search" size={21} />
          <strong>{t('No matching people')}</strong>
          {query && (
            <button type="button" className="link" onClick={clear}>
              {t('Clear search')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
