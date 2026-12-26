import {
  CATEGORY_LABELS,
  type BacklogItem,
  type MoscowCategory,
  type TaskDetail,
} from '@gameweld/domain';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api.ts';
import { t } from '../i18n/index.ts';
import { searchText } from '../searchText.ts';
import { ActionMenu, type ActionMenuHandle } from './ActionMenu.tsx';
import { BoardActionHeader } from './BoardActions.tsx';
import { CardIcon } from './CardIcon.tsx';

type Props = {
  task: TaskDetail;
  projectId: string;
  onMove: (itemId: string) => Promise<boolean>;
};

function Priority({ category }: { category: MoscowCategory }) {
  const name = t(CATEGORY_LABELS[category]);
  return (
    <span className={'move-priority hue-' + category} title={name}>
      <span aria-hidden="true">{CATEGORY_LABELS[category][0]}</span>
      <span className="sr-only">{name}</span>
    </span>
  );
}

export function MoveTaskMenu({ task, projectId, onMove }: Props) {
  const menu = useRef<ActionMenuHandle>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function move(id: string) {
    if (busy || id === task.item.id) return false;
    setBusy(true);
    try {
      const ok = await onMove(id);
      if (ok) menu.current?.close();
      return ok;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="move-summary">
      <div className="move-origin">
        <span className="symbol">
          <CardIcon name="parent" size={18} />
        </span>
        <div className="origin-copy">
          <span>{t('Current backlog item')}</span>
          <strong>{task.item.title}</strong>
        </div>
      </div>
      <ActionMenu
        ref={menu}
        label={t('Move task…')}
        triggerClassName="launch-move"
        triggerContent={
          <>
            <CardIcon name="transfer" size={15} />
            {t('Move task…')}
          </>
        }
        triggerProps={{ disabled: busy && !open }}
        popoverClassName="move-popover board-actions options-popover"
        onOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
      >
        {open && (
          <Destinations
            key={task.item.id}
            task={task}
            projectId={projectId}
            busy={busy}
            onMove={move}
          />
        )}
      </ActionMenu>
    </div>
  );
}

function Destinations({ task, projectId, onMove, busy }: Props & { busy: boolean }) {
  const [items, setItems] = useState<BacklogItem[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const group = useId();

  // Fetch only while open. A dismissed picker cannot populate a later one.
  useEffect(() => {
    let current = true;
    api.backlog(projectId).then(
      (all) => {
        if (current) setItems(all.filter((item) => item.id !== task.item.id));
      },
      () => {
        if (current) setLoadFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [projectId, task.item.id, attempt]);

  const term = searchText(query.trim());
  const matches =
    (term ? items?.filter((item) => searchText(item.title).includes(term)) : items) ?? [];
  const destination = matches.find((item) => item.id === target);
  function filter(value: string) {
    setQuery(value);
    if (destination && !searchText(destination.title).includes(searchText(value.trim())))
      setTarget('');
  }
  async function confirm() {
    if (!destination || busy) return;
    setFailed(false);
    if (!(await onMove(destination.id))) setFailed(true);
  }

  return (
    <>
      <BoardActionHeader icon="transfer" title={t('Move task')}>
        <span title={task.title}>{task.title}</span>
      </BoardActionHeader>
      <div className="actions-body" aria-busy={busy || (!items && !loadFailed)}>
        <div className="move-from">
          <span>{t('From', undefined, 'move task')}</span>
          <Priority category={task.item.category} />
          <strong>{task.item.title}</strong>
        </div>
        {loadFailed ? (
          <div className="move-empty">
            <span role="alert">{t('Could not load backlog items.')}</span>
            <button
              type="button"
              className="link"
              onClick={() => {
                setLoadFailed(false);
                setAttempt((n) => n + 1);
              }}
            >
              {t('Try again')}
            </button>
          </div>
        ) : !items ? (
          <div className="move-empty" role="status">
            {t('Loading…')}
          </div>
        ) : !items.length ? (
          <div className="move-empty">
            <CardIcon name="parent" size={21} />
            <strong>{t('No other backlog items')}</strong>
            <span>{t('Add another item to the backlog before moving the task.')}</span>
          </div>
        ) : (
          <>
            <div className="move-search">
              <CardIcon name="search" size={16} />
              <input
                ref={search}
                autoFocus
                type="text"
                role="searchbox"
                value={query}
                disabled={busy}
                aria-label={t('Search backlog…')}
                placeholder={t('Search backlog…')}
                onChange={(event) => filter(event.target.value)}
              />
              {query && matches.length > 0 && (
                <button
                  type="button"
                  className="quiet"
                  aria-label={t('Clear search')}
                  disabled={busy}
                  onClick={() => {
                    filter('');
                    search.current?.focus();
                  }}
                >
                  <CardIcon name="close" />
                </button>
              )}
            </div>
            <div className="move-caption">
              <strong id={group}>{t('To', undefined, 'move task')}</strong>
              <span aria-live="polite">
                {term
                  ? t('{count} of {total}', { count: matches.length, total: items.length })
                  : items.length}
              </span>
            </div>
            {matches.length ? (
              <div className="move-items" role="radiogroup" aria-labelledby={group}>
                {matches.map((item) => (
                  <label key={item.id} className="move-choice">
                    <input
                      type="radio"
                      name={group}
                      value={item.id}
                      checked={item.id === target}
                      disabled={busy}
                      onChange={() => {
                        setTarget(item.id);
                        setFailed(false);
                      }}
                    />
                    <Priority category={item.category} />
                    <span>{item.title}</span>
                    {item.id === target && <CardIcon name="done" size={16} />}
                  </label>
                ))}
              </div>
            ) : (
              <div className="move-empty">
                <CardIcon name="search" size={21} />
                <strong>{t('No matching items')}</strong>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    filter('');
                    search.current?.focus();
                  }}
                >
                  {t('Clear search')}
                </button>
              </div>
            )}
          </>
        )}
        {failed && (
          <p role="alert" className="error">
            {t('Could not move the task. Please try again.')}
          </p>
        )}
      </div>
      <div className="action-foot">
        <button type="button" data-close-menu disabled={busy}>
          {items?.length ? t('Cancel') : t('Close')}
        </button>
        {!!items?.length && (
          <button
            type="button"
            className="primary"
            disabled={!destination || busy}
            onClick={() => void confirm()}
          >
            <CardIcon name="arrow" size={15} />
            {busy ? t('Saving…') : t('Move task')}
          </button>
        )}
      </div>
    </>
  );
}
