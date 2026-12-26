import type { BoardColumn, BoardView } from '@gameweld/domain';
import { useState } from 'react';
import { Link } from 'react-router';
import { t, tj } from '../i18n/index.ts';
import { useTaskLinks } from '../taskLinks.ts';
import { CardIcon } from './CardIcon.tsx';
import { ConfirmationDialog, Impact } from './ConfirmationDialog.tsx';

const emphasis = { 1: (name: string) => <strong>{name}</strong> };

export function DeleteColumnDialog({
  board,
  column,
  error,
  onDelete,
  onDismiss,
}: {
  board: BoardView;
  column: BoardColumn;
  error: string | null;
  onDelete: () => Promise<boolean>;
  onDismiss: () => void;
}) {
  const links = useTaskLinks(board.projectId);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  // A filter can hide every visible card. Only the complete column determines eligibility.
  const cards = board.cards[column.id] ?? [];
  const blocked = cards.length > 0;
  const index = board.columns.findIndex((c) => c.id === column.id);
  const previous = board.columns[index - 1];
  const next = board.columns[index + 1];
  const title = blocked ? t('Column isn’t empty') : t('Delete column?');

  async function confirm() {
    if (saving || blocked || column.kind !== 'intermediate' || board.state !== 'active') return;
    setSaving(true);
    setFailed(false);
    try {
      if (await onDelete()) onDismiss();
      else setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ConfirmationDialog
      className={'delete-column-dialog ' + (blocked ? 'has-blockers' : 'deletion')}
      icon={blocked ? 'lock' : 'trash'}
      title={title}
      subject={column.name}
      label={t('{action} {title}', { action: title, title: column.name })}
      saving={saving}
      onDismiss={onDismiss}
      cancelLabel={blocked ? t('Close') : t('Cancel')}
      action={
        blocked ? (
          <button
            type="button"
            className="primary"
            disabled={saving}
            onClick={(event) => {
              const heading = event.currentTarget.closest('.lane-head');
              onDismiss();
              requestAnimationFrame(() =>
                heading?.scrollIntoView({ block: 'center', inline: 'center' }),
              );
            }}
          >
            <CardIcon name="board" size={15} />
            {t('Show column')}
          </button>
        ) : (
          <button
            type="button"
            className="primary"
            disabled={saving}
            onClick={() => void confirm()}
          >
            <CardIcon name="trash" size={15} />
            {saving ? t('Deleting…') : t('Delete column')}
          </button>
        )
      }
    >
      {blocked ? (
        <>
          <Impact icon="board">
            {cards.length === 1
              ? tj(
                  'First, move this task to another column on the “<1>{board}</1>” Workboard.',
                  { board: board.name },
                  emphasis,
                )
              : tj(
                  'First, move these tasks to other columns on the “<1>{board}</1>” Workboard.',
                  { board: board.name },
                  emphasis,
                )}
          </Impact>
          <div className="column-caption">
            {t('Tasks to move')}
            <span className="task-total">{cards.length}</span>
          </div>
          <ul className="archive-blockers">
            {cards.map((card) => (
              <li key={card.id}>
                <Link {...links.link(card.id)} onClick={onDismiss}>
                  <CardIcon name="todo" size={14} />
                  <span>{card.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <Impact icon="board">
            {tj(
              'This column is empty. Removing it from the “<1>{board}</1>” Workboard won’t affect any tasks.',
              { board: board.name },
              emphasis,
            )}
          </Impact>
          {previous && next && (
            <>
              <div className="column-caption">{t('Layout after deletion')}</div>
              <div className="column-flow">
                <span className="column-neighbor">{previous.name}</span>
                <CardIcon name="arrow" size={16} />
                <span className="column-neighbor">{next.name}</span>
              </div>
            </>
          )}
          <div className="restore-info">
            <CardIcon name="warning" size={16} />
            <span>{t('Deleting a column can’t be undone.')}</span>
          </div>
          {failed && error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </ConfirmationDialog>
  );
}
