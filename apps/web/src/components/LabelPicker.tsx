import { LABEL_COLORS, type Label, type LabelColor, type TaskDetail } from '@gameweld/domain';
import { useRef, useState } from 'react';
import { api } from '../api.ts';
import { t } from '../i18n/index.ts';
import { useProject } from '../pages/ProjectPage.tsx';
import { searchText } from '../searchText.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { ActionMenu } from './ActionMenu.tsx';
import { BoardActionHeader } from './BoardActions.tsx';
import { CardIcon } from './CardIcon.tsx';
import { LabelChip } from './TaskBadges.tsx';

type Draft = { original: Label | null; name: string; color: LabelColor };
const maxName = 40;

/** Task membership changes immediately. Editing or deleting a project label requires a Director. */
export function LabelPicker({
  task,
  onPatch,
}: {
  task: TaskDetail;
  onPatch: (input: { labelIds: string[] }) => Promise<boolean>;
}) {
  const { project, reload } = useProject();
  const canManage = project.permissions['backlog.manage'];
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useErrorMessage();
  const mine = new Set(task.labels.map((l) => l.id));
  const term = searchText(query.trim());
  const matches = project.labels.filter((l) => searchText(l.name).includes(term));
  const original = draft?.original;
  const heading = confirming
    ? t('Delete label?')
    : original
      ? t('Edit label')
      : draft
        ? t('New label')
        : t('Task labels');

  function reset() {
    setDraft(null);
    setConfirming(false);
    setError(null);
    setQuery('');
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError('Something went wrong', e);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    const name = draft?.name.trim();
    if (!draft || !name || confirming) return;
    const input = { name, color: draft.color };
    if (original) {
      if (!canManage) return;
      await api.updateLabel(project.id, original.id, input);
      await reload();
      reset();
      return;
    }
    const all = await api.createLabel(project.id, input);
    const created = all.find((l) => l.name.toLowerCase() === name.toLowerCase());
    await reload();
    // Creation succeeded even if the task changed while the request was in flight.
    reset();
    if (!created || !(await onPatch({ labelIds: [...mine, created.id] }))) {
      setError('The label was created but could not be added to this task.');
    }
  }

  async function remove() {
    if (!canManage || !confirming || !original) return;
    await api.deleteLabel(project.id, original.id);
    await reload();
    reset();
  }

  return (
    <ActionMenu
      label={t('Labels')}
      triggerClassName="quiet label-add"
      triggerContent={task.labels.length === 0 ? t('+ Add label') : t('Edit')}
      popoverClassName={
        'label-popover board-actions options-popover' + (confirming ? ' label-delete' : '')
      }
      onOpen={() => search.current?.focus()}
      onClose={reset}
    >
      <BoardActionHeader icon={confirming ? 'trash' : 'tag'} title={heading}>
        <span title={task.title}>{task.title}</span>
      </BoardActionHeader>
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
      {!draft ? (
        <>
          <div className="actions-body">
            <div className="label-search">
              <CardIcon name="search" size={16} />
              <input
                ref={search}
                autoFocus
                type="text"
                role="searchbox"
                value={query}
                aria-label={t('Search labels…')}
                placeholder={t('Search labels…')}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button
                  className="quiet"
                  type="button"
                  aria-label={t('Clear search')}
                  onClick={() => {
                    setQuery('');
                    search.current?.focus();
                  }}
                >
                  <CardIcon name="close" />
                </button>
              )}
            </div>
            <div className="label-heading">
              <strong>{t('Project labels')}</strong>
              <span aria-live="polite">
                {t('{count} of {total} selected', {
                  count: project.labels.filter((l) => mine.has(l.id)).length,
                  total: project.labels.length,
                })}
              </span>
            </div>
            {!matches.length && (
              <p className="muted" role="status">
                {project.labels.length
                  ? t('No matching labels')
                  : t('No labels in this project yet.')}
              </p>
            )}
            {matches.map((l) => (
              <div key={l.id} className="label-row">
                <label>
                  <input
                    type="checkbox"
                    checked={mine.has(l.id)}
                    disabled={busy}
                    onChange={(e) => {
                      const labelIds = e.target.checked
                        ? [...mine, l.id]
                        : [...mine].filter((id) => id !== l.id);
                      void run(async () => {
                        await onPatch({ labelIds });
                      });
                    }}
                  />
                  <LabelChip label={l} />
                </label>
                {canManage && (
                  <button
                    className="quiet"
                    type="button"
                    disabled={busy}
                    aria-label={t('Edit label {name}', { name: l.name })}
                    onClick={() => {
                      setError(null);
                      setDraft({ original: l, name: l.name, color: l.color });
                    }}
                  >
                    <CardIcon name="edit" size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="action-foot">
            <button
              type="button"
              className="primary label-create"
              disabled={busy}
              onClick={() => {
                setError(null);
                setDraft({ original: null, name: '', color: 'blue' });
              }}
            >
              <CardIcon name="add" size={15} />
              {t('Add label')}
            </button>
          </div>
        </>
      ) : confirming && original ? (
        <>
          <div className="actions-body">
            <LabelChip label={original} />
            <p>
              {t(
                'This will remove the label from the project and all its tasks. This action cannot be undone.',
              )}
            </p>
          </div>
          <div className="action-foot">
            <button
              type="button"
              autoFocus
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setError(null);
              }}
            >
              {t('Cancel')}
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy || !canManage}
              onClick={() => void run(remove)}
            >
              <CardIcon name="trash" size={15} />
              {t('Delete label')}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className={'actions-body ' + (original ? 'label-edit' : 'label-new')}>
            <div className="label-heading">
              <strong>{t('Label name')}</strong>
              <span>
                {draft.name.length} / {maxName}
              </span>
            </div>
            <input
              type="text"
              className="label-input"
              autoFocus
              disabled={busy}
              maxLength={maxName}
              value={draft.name}
              aria-label={original ? t('Label name') : t('New label name')}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void run(save);
                }
              }}
            />
            <div className="label-heading">
              <strong>{t('Colour')}</strong>
            </div>
            <Swatches
              value={draft.color}
              disabled={busy}
              onChange={(color) => setDraft({ ...draft, color })}
            />
            <div className="label-preview">
              <span>{t('Preview')}</span>
              <LabelChip
                label={{ name: draft.name.trim() || t('New label'), color: draft.color }}
              />
            </div>
            <div className="label-note">
              <CardIcon name={original ? 'team' : 'tag'} size={16} />
              {original
                ? t('Changes will apply to all tasks with this label.')
                : t('The new label will be added to this task.')}
            </div>
          </div>
          <div className="action-foot">
            {original && canManage && (
              <button
                type="button"
                className="quiet label-remove"
                disabled={busy}
                onClick={() => {
                  setConfirming(true);
                  setError(null);
                }}
              >
                <CardIcon name="trash" size={15} />
                {t('Delete')}
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setError(null);
                setDraft(null);
              }}
            >
              {t('Cancel')}
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy || !draft.name.trim() || Boolean(original && !canManage)}
              onClick={() => void run(save)}
            >
              <CardIcon name={original ? 'done' : 'add'} size={15} />
              {original ? t('Save') : t('Add')}
            </button>
          </div>
        </>
      )}
    </ActionMenu>
  );
}

function Swatches({
  value,
  onChange,
  disabled,
}: {
  value: LabelColor;
  onChange: (color: LabelColor) => void;
  disabled: boolean;
}) {
  return (
    <div className="swatches" role="radiogroup" aria-label={t('Label colour')}>
      {LABEL_COLORS.map((color, index) => (
        <button
          key={color}
          type="button"
          role="radio"
          disabled={disabled}
          aria-checked={value === color}
          aria-label={t(color)}
          title={t(color)}
          className={'label-swatch label-' + color}
          tabIndex={value === color ? 0 : -1}
          onKeyDown={(e) => {
            const offset = ['ArrowRight', 'ArrowDown'].includes(e.key)
              ? 1
              : ['ArrowLeft', 'ArrowUp'].includes(e.key)
                ? -1
                : 0;
            if (!offset) return;
            e.preventDefault();
            const next = (index + offset + LABEL_COLORS.length) % LABEL_COLORS.length;
            e.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
            onChange(LABEL_COLORS[next]!);
          }}
          onClick={() => onChange(color)}
        >
          {value === color && <CardIcon name="done" size={16} />}
        </button>
      ))}
    </div>
  );
}
