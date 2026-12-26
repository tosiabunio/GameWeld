import { ScopeMeter } from './ScopeMeter.tsx';
import type { BoardView, ScopeItem } from '@gameweld/domain';
import { useId, useState } from 'react';
import { t } from '../i18n/index.ts';
import { CardIcon } from './CardIcon.tsx';
import { ConfirmationDialog, Impact } from './ConfirmationDialog.tsx';

export function RemoveScopeDialog({
  board,
  item,
  error,
  onRemove,
  onDismiss,
}: {
  board: BoardView;
  item: ScopeItem;
  error: string | null;
  onRemove: (returnTasks: boolean) => Promise<boolean>;
  onDismiss: () => void;
}) {
  const group = useId();
  const [returnTasks, setReturnTasks] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  // Only cards on this board are affected, including those hidden by filters.
  const cards = Object.values(board.cards)
    .flat()
    .filter((card) => card.itemId === item.id);
  const unfinished = cards.filter((card) => !card.completed).length;
  const hasCompleted = cards.length > unfinished;
  const disabled = saving || (unfinished > 0 && returnTasks === null);

  async function confirm() {
    if (disabled) return;
    setSaving(true);
    setFailed(false);
    try {
      if (await onRemove(unfinished > 0 && returnTasks === true)) onDismiss();
      else setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  function option(value: boolean, title: string, description: string) {
    return (
      <label className="scope-choice">
        <CardIcon name={value ? 'breakdown' : 'board'} size={17} />
        <span className="scope-choice-copy">
          <strong>{title}</strong>
          <span id={group + String(value)}>{description}</span>
        </span>
        <input
          type="radio"
          name={group}
          aria-label={title}
          aria-describedby={group + String(value)}
          checked={returnTasks === value}
          disabled={saving}
          onChange={() => setReturnTasks(value)}
        />
      </label>
    );
  }
  return (
    <ConfirmationDialog
      className="scope-remove-dialog archive"
      title={t('Remove from scope?')}
      subject={item.title}
      label={t('Remove {title} from scope', { title: item.title })}
      icon="leave"
      saving={saving}
      onDismiss={onDismiss}
      action={
        <button
          type="button"
          className="primary"
          disabled={disabled}
          onClick={() => void confirm()}
        >
          <CardIcon name="leave" size={15} />
          {saving ? t('Removing…') : t('Remove from scope')}
        </button>
      }
    >
      <ScopeMeter board={board} change={-1} />
      {unfinished > 0 ? (
        <div role="radiogroup" aria-labelledby={group}>
          <div className="scope-question" id={group}>
            <strong>{t('Unfinished tasks')}</strong>
            <span className="scope-qty">{unfinished}</span>
          </div>
          {option(
            true,
            t('Return to Breakdown'),
            t('The cards will leave the Workboard. The tasks will stay unfinished.'),
          )}
          {option(
            false,
            t('Keep on the Workboard'),
            t('Cards will stay in their columns with the “Out of scope” label.'),
          )}
        </div>
      ) : (
        <Impact icon={hasCompleted ? 'done' : 'parent'}>
          {hasCompleted
            ? t('All tasks for this item on the Workboard are complete.')
            : t('This item has no tasks on the Workboard.')}
        </Impact>
      )}
      <div className="restore-info">
        <CardIcon name="info" size={16} />
        <span>
          {hasCompleted
            ? t('The item will stay in the Backlog. Completed cards will remain on the Workboard.')
            : t('The item will stay in the Backlog.')}
        </span>
      </div>
      {failed && error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </ConfirmationDialog>
  );
}
