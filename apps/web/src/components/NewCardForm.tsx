import { TASK_CATEGORY_LABELS, type BoardView, type TaskCategory } from '@gameweld/domain';
import { useEffect, useId, useMemo, useState } from 'react';
import { api } from '../api.ts';
import { t } from '../i18n/index.ts';
import { useDraftSlot, useLocalSave } from '../localDraft.ts';
import { useProject } from '../pages/ProjectPage.tsx';
import { CardIcon } from './CardIcon.tsx';
import { DraftStatus } from './DraftStatus.tsx';

const titleLimit = 500;

/** Section 8: creating a card on the board. One item in scope is the default parent; several require a choice. */
export function NewCardForm({
  board,
  category,
  onCreate,
}: {
  board: BoardView;
  category: TaskCategory;
  onCreate: (input: { itemId?: string; category: TaskCategory; title: string }) => Promise<boolean>;
}) {
  const { project } = useProject();
  const hintId = useId();
  const categoryName = t(TASK_CATEGORY_LABELS[category]);
  const label = t('New {category} task', { category: categoryName });
  const canPlaceOutside = project.permissions['out_of_scope.approve'];
  const slot = useDraftSlot('new-card:' + board.id + ':' + category, true);
  const restored = slot.initial as { title?: unknown; itemId?: unknown } | null;
  const [title, setTitle] = useState(typeof restored?.title === 'string' ? restored.title : '');
  const [open, setOpen] = useState(!!title);
  const [saving, setSaving] = useState(false);
  const defaultItem = board.scope.length === 1 ? board.scope[0]!.id : '';
  const [itemId, setItemId] = useState(
    typeof restored?.itemId === 'string' ? restored.itemId : defaultItem,
  );
  const payload = useMemo(() => (title.trim() ? { title, itemId } : null), [title, itemId]);
  const local = useLocalSave(slot, payload);
  const [others, setOthers] = useState<{ id: string; title: string }[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (!open) setItemId(defaultItem);
  }, [defaultItem, open]);
  useEffect(() => {
    if (!open || !canPlaceOutside) return;
    let current = true;
    setLoadFailed(false);
    setOthers([]);
    void api.backlog(project.id).then(
      (items) => {
        if (!current) return;
        setOthers(
          items
            .filter((i) => i.state === 'open' && !board.scope.some((s) => s.id === i.id))
            .map(({ id, title }) => ({ id, title })),
        );
      },
      () => {
        if (current) setLoadFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [open, canPlaceOutside, project.id, board.scope]);

  if (!open) {
    return (
      <button type="button" className="link" onClick={() => setOpen(true)} aria-label={label}>
        {t('+ New task')}
      </button>
    );
  }
  // Never silently move a restored draft to a different parent after scope changes.
  const inScope = board.scope.some((i) => i.id === itemId);
  const outside = !inScope && canPlaceOutside && others.some((i) => i.id === itemId);
  const available = inScope || outside;
  const parentRequired = board.scope.length !== 1 || !inScope;
  const noScope = board.scope.length === 0;
  const warning = outside || noScope;
  const hint = outside
    ? t('This task will be outside the Workboard scope.')
    : noScope
      ? t('There are no backlog items in scope yet.')
      : !parentRequired
        ? t('Only one item in scope. Selected automatically.')
        : null;

  return (
    <form
      className="form new-card"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        if (saving || !available || !title.trim()) return;
        setSaving(true);
        void onCreate({ ...(itemId ? { itemId } : {}), category, title: title.trim() }).then(
          (ok) => {
            setSaving(false);
            if (ok) {
              slot.discard();
              setTitle('');
              setOpen(false);
            }
          },
        );
      }}
    >
      <div className="new-card-heading">
        <strong>{t('New task')}</strong>
        <span className="new-card-type">
          <CardIcon name={category} size={14} />
          {categoryName}
        </span>
      </div>
      <label>
        <span className="new-card-caption">
          {t('Title')}
          <span className="new-card-length" aria-hidden="true">
            {title.length} / {titleLimit}
          </span>
        </span>
        <input
          placeholder={t('What needs to be done?')}
          value={title}
          readOnly={saving}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={titleLimit}
          autoFocus={!local.restored}
          required
        />
      </label>
      <label>
        {t('Backlog item')}
        <span className={available ? 'new-card-field' : 'new-card-field unset'}>
          <CardIcon name="parent" size={15} />
          <select
            aria-describedby={hint ? hintId : undefined}
            value={available ? itemId : ''}
            disabled={saving}
            onChange={(e) => setItemId(e.target.value)}
            required={parentRequired}
            aria-label={t('Parent backlog item')}
          >
            {parentRequired && (
              <option value="">
                {noScope && !canPlaceOutside ? t('No items') : t('Choose an item')}
              </option>
            )}
            {board.scope.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
            {canPlaceOutside && others.length > 0 && (
              <optgroup label={t('Outside scope (placed as an exception)')}>
                {others.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.title}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <CardIcon name="down" size={14} />
        </span>
      </label>
      {hint && (
        <div
          id={hintId}
          role="status"
          className={warning ? 'new-card-help new-card-warning' : 'new-card-help'}
        >
          <CardIcon name={warning ? 'warning' : 'info'} size={14} />
          {hint}
        </div>
      )}
      {canPlaceOutside && loadFailed && (
        <div role="alert" className="new-card-help error">
          <CardIcon name="warning" size={14} />
          {t('Could not load backlog items.')}
        </div>
      )}
      {title.trim() && <DraftStatus draft={local} variant="compact" />}
      <div className="new-card-actions">
        <button
          type="button"
          disabled={saving}
          onClick={() => {
            setTitle('');
            setOpen(false);
          }}
        >
          {t('Cancel')}
        </button>
        <button
          type="submit"
          className="primary"
          disabled={saving || title.trim() === '' || !available}
        >
          <CardIcon name="add" size={15} />
          {t('Add to board')}
        </button>
      </div>
    </form>
  );
}
