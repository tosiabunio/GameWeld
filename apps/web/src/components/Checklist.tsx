import type { ChecklistItem, UpdateChecklistItemInput } from '@gameweld/domain';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ClipboardEvent } from 'react';
import { ConfirmationDialog } from './ConfirmationDialog.tsx';
import { CardIcon } from './CardIcon.tsx';
import { t, tj } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';

const STEP_LIMIT = 500;
type AddItems = (titles: string[]) => Promise<void>;

/** Progress of a task's checklist, as cards show it when the task has one. */
export function ChecklistProgress({ checklist }: { checklist: { total: number; done: number } }) {
  if (checklist.total === 0) return null;
  const all = checklist.done === checklist.total;
  return (
    <span
      className={`checklist-progress${all ? ' all' : ''}`}
      title={t('Checklist: {done} of {total} done', {
        done: checklist.done,
        total: checklist.total,
      })}
    >
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
        <rect
          x="1.75"
          y="1.75"
          width="12.5"
          height="12.5"
          rx="3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="m4.75 8.25 2.25 2.25 4.25-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="sr-only">{t('Checklist')} </span>
      {checklist.done}/{checklist.total}
    </span>
  );
}

/**
 * The checklist in a task's window: the small steps of one piece of work. Ticking them is a
 * convenience for whoever does the task and decides nothing about its completion.
 */
export function Checklist({
  items,
  canEdit,
  onAdd,
  onUpdate,
  onRemove,
  onRename,
  onDirty,
}: {
  items: ChecklistItem[];
  canEdit: boolean;
  onAdd: AddItems;
  onUpdate: (id: string, input: UpdateChecklistItemInput) => Promise<boolean>;
  onRemove: (id: string) => Promise<void>;
  onRename: (id: string, title: string) => Promise<void>;
  onDirty: (dirty: boolean) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [addDirty, setAddDirty] = useState(false);
  const [editDirty, setEditDirty] = useState(false);
  const selected = canEdit && items.find((item) => item.id === removeId);
  const editor = canEdit && items.find((item) => item.id === editing);
  useLayoutEffect(
    () => onDirty(canEdit && (addDirty || (!!editor && editDirty))),
    [canEdit, addDirty, editor, editDirty, onDirty],
  );

  // A tick shows at once and the server's word replaces it, so the box never jumps back while
  // the request is on its way.
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  useEffect(() => setTicked({}), [items]);
  const isDone = (item: ChecklistItem) => ticked[item.id] ?? item.done;
  const done = items.filter(isDone).length;
  if (items.length === 0 && !canEdit) return null;

  return (
    <section
      className="checklist task-sheet"
      aria-labelledby="checklist-heading"
      data-testid="checklist"
    >
      <div className="row between">
        <h2 id="checklist-heading">
          <CardIcon name="checklist" size={17} />
          {t('Checklist')}
        </h2>
        {items.length > 0 && (
          <span className="muted small checklist-count">
            <span aria-hidden="true">{Math.round((100 * done) / items.length)}%</span>
            <span className="task-count" data-testid="checklist-count">
              {done}/{items.length}
            </span>
          </span>
        )}
      </div>
      {items.length > 0 && (
        <progress value={done} max={items.length} aria-label={t('Checklist progress')} />
      )}
      <ul>
        {items.map((item) =>
          editor && editor.id === item.id ? (
            <li key={item.id} className="editing">
              <ChecklistEntry
                item={item}
                done={isDone(item)}
                onDirty={setEditDirty}
                onCancel={() => setEditing(null)}
                onSave={async (title) => {
                  await onRename(item.id, title);
                  setEditing(null);
                }}
              />
            </li>
          ) : (
            <li key={item.id} className={isDone(item) ? 'done' : undefined}>
              <input
                type="checkbox"
                checked={isDone(item)}
                disabled={!canEdit}
                onChange={(e) => {
                  const next = e.target.checked;
                  setTicked((was) => ({ ...was, [item.id]: next }));
                  void onUpdate(item.id, { done: next }).then(
                    (ok) => ok || setTicked((was) => ({ ...was, [item.id]: item.done })),
                  );
                }}
                aria-label={item.title}
              />
              {canEdit ? (
                <button
                  type="button"
                  className="checklist-title"
                  title={t('Click to rename')}
                  disabled={!!editor}
                  onClick={() => {
                    setEditDirty(false);
                    setEditing(item.id);
                  }}
                >
                  {item.title}
                </button>
              ) : (
                <span className="checklist-title">{item.title}</span>
              )}
              {canEdit && !editor && (
                <button
                  type="button"
                  className="quiet checklist-remove"
                  aria-label={t('Remove {title}', { title: item.title })}
                  title={t('Remove')}
                  aria-haspopup="dialog"
                  onClick={() => setRemoveId(item.id)}
                >
                  <CardIcon name="trash" size={15} />
                </button>
              )}
            </li>
          ),
        )}
      </ul>
      {canEdit && <ChecklistEntry onAdd={onAdd} onDirty={setAddDirty} hidden={!!editor} />}
      {selected && (
        <RemoveChecklistItem
          key={selected.id}
          item={selected}
          done={isDone(selected)}
          onDismiss={() => setRemoveId(null)}
          onConfirm={() => onRemove(selected.id)}
        />
      )}
    </section>
  );
}

function RemoveChecklistItem({
  item,
  done,
  onDismiss,
  onConfirm,
}: {
  item: ChecklistItem;
  done: boolean;
  onDismiss: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useErrorMessage();
  async function confirm() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await onConfirm();
      onDismiss();
    } catch (e) {
      setError('Couldn’t remove the checklist item. Please try again.', e);
      setSaving(false);
    }
  }
  return (
    <ConfirmationDialog
      className="resource-delete-dialog step-delete-dialog deletion"
      title={t('Remove checklist item?')}
      subject={t('Checklist')}
      icon="trash"
      label={t('Remove {title}', { title: item.title })}
      saving={saving}
      onDismiss={onDismiss}
      action={
        <button type="button" className="primary" disabled={saving} onClick={() => void confirm()}>
          <CardIcon name="trash" size={15} />
          {saving ? t('Removing…') : t('Remove item', undefined, 'checklist')}
        </button>
      }
    >
      <div className="delete-quote">
        <CardIcon name={done ? 'complete' : 'todo'} size={17} />
        <strong>{item.title}</strong>
      </div>
      <div className="delete-caution">
        <CardIcon name="warning" size={16} />
        <span>{t('Only this checklist item will be removed. The task will stay in place.')}</span>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </ConfirmationDialog>
  );
}

type EntryProps = { onDirty: (dirty: boolean) => void } & (
  | { item?: undefined; onAdd: AddItems; hidden: boolean }
  | {
      item: ChecklistItem;
      done: boolean;
      onSave: (title: string) => Promise<void>;
      onCancel: () => void;
    }
);

function ChecklistEntry(props: EntryProps) {
  const { item, onDirty } = props;
  const hidden = !props.item && props.hidden;
  const [draft, setDraft] = useState(item?.title ?? '');
  const title = draft.trim();
  const dirty = item ? title !== item.title : !!title;
  useLayoutEffect(() => onDirty(dirty), [dirty, onDirty]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useErrorMessage();
  const fieldId = useId();
  const tipId = useId();
  const field = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const area = field.current;
    if (!area || hidden || CSS.supports('field-sizing', 'content')) return;
    area.style.height = 'auto';
    area.style.height = area.scrollHeight + 2 + 'px';
  }, [draft, hidden]);

  async function save(titles: string[]) {
    if (saving || !titles.length) return;
    if (titles.some((title) => title.length > STEP_LIMIT)) {
      setError('Each item can have up to 500 characters.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (props.item) {
        await props.onSave(title);
      } else {
        await props.onAdd(titles);
        setDraft('');
      }
    } catch (e) {
      setError(
        item
          ? 'Couldn’t save changes. Please try again.'
          : titles.length === 1
            ? 'Couldn’t add the item. Please try again.'
            : 'Couldn’t add all items. Check the list before trying again.',
        e,
      );
    } finally {
      setSaving(false);
    }
  }

  /** A pasted list becomes one item per line, without bullets or checkboxes. */
  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const lines = event.clipboardData
      .getData('text')
      .split(/\r\n?|\n/)
      .filter((line) => line.trim());
    if (lines.length < 2) return;
    event.preventDefault();
    const titles = lines.map((line) =>
      line.replace(/^\s*(?:[-*+]|\d+[.)])?\s*(?:\[[ xX]?\]\s*)?/, '').trim(),
    );
    void save(titles.filter(Boolean));
  }

  const input = (
    <div className="entry-input">
      <CardIcon name={item ? 'edit' : 'todo'} size={16} />
      <textarea
        id={fieldId}
        ref={field}
        rows={1}
        value={draft}
        readOnly={saving}
        maxLength={STEP_LIMIT}
        autoFocus={!!item}
        aria-label={item ? t('Item text') : t('New checklist item')}
        aria-describedby={tipId}
        placeholder={item ? t('Enter item text…') : t('Type a step or paste a list…')}
        onChange={(e) => {
          setDraft(e.target.value.replace(/[\r\n]+/g, item ? ' ' : ''));
          if (error) setError(null);
        }}
        onPaste={item ? undefined : paste}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          e.currentTarget.form?.requestSubmit();
        }}
      />
    </div>
  );
  return (
    <form
      className={item ? 'checklist-entry step-editor' : 'checklist-entry'}
      hidden={hidden}
      aria-label={item ? t('Rename {title}', { title: item.title }) : t('Add checklist item')}
      onSubmit={(event) => {
        event.preventDefault();
        if (title && dirty) void save([title]);
      }}
      onKeyDown={(event) => {
        if (props.item && event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          if (!saving) props.onCancel();
        }
      }}
    >
      <div className="entry-label">
        <label htmlFor={fieldId}>
          {item ? t('Edit item', undefined, 'checklist') : t('New item', undefined, 'checklist')}
        </label>
        {props.item && props.done && (
          <span className="step-done">
            <CardIcon name="complete" size={13} />
            {t('Completed', undefined, 'checklist')}
          </span>
        )}
        <span className={draft.length === STEP_LIMIT ? 'full' : undefined} aria-hidden="true">
          {draft.length} / {STEP_LIMIT}
        </span>
      </div>
      {item ? (
        input
      ) : (
        <div className="entry-row">
          {input}
          <button type="submit" className="primary" disabled={!title || saving}>
            <CardIcon name={saving ? 'reset' : 'add'} size={16} />
            {saving ? t('Adding…') : t('Add item', undefined, 'checklist')}
          </button>
        </div>
      )}
      {error && (
        <div role="alert" className="entry-failed">
          <CardIcon name="warning" size={15} />
          <span>{error}</span>
        </div>
      )}
      {props.item ? (
        <div className="edit-foot">
          <div className="entry-tip" id={tipId}>
            <span>{tj('<1>Enter</1> saves', undefined, { 1: (key) => <kbd>{key}</kbd> })}</span>
            <span>{tj('<1>Esc</1> cancels', undefined, { 1: (key) => <kbd>{key}</kbd> })}</span>
          </div>
          <div className="edit-actions">
            <button type="button" disabled={saving} onClick={props.onCancel}>
              {t('Cancel')}
            </button>
            <button type="submit" className="primary" disabled={saving || !title || !dirty}>
              <CardIcon name={saving ? 'reset' : 'done'} size={16} />
              {saving ? t('Saving…') : t('Save')}
            </button>
          </div>
        </div>
      ) : (
        <div className="entry-tip" id={tipId}>
          <span>
            {tj('<1>Enter</1> adds an item', undefined, { 1: (key) => <kbd>{key}</kbd> })}
          </span>
          <span>{t('Each pasted line becomes a separate item.')}</span>
        </div>
      )}
    </form>
  );
}
