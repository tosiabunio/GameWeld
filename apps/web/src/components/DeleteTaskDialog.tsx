import type { TaskDetail } from '@gameweld/domain';
import { useState } from 'react';
import { t, tj } from '../i18n/index.ts';
import { ConfirmationDialog, Impact } from './ConfirmationDialog.tsx';
import { CardIcon } from './CardIcon.tsx';

const emphasis = { 1: (name: string) => <strong>{name}</strong> };

export function DeleteTaskDialog({
  task,
  error,
  onDelete,
}: {
  task: TaskDetail;
  error: string | null;
  onDelete: () => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function confirm() {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      if (!(await onDelete())) setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <p className="muted">{t('Deleted tasks can be restored.')}</p>
      <div className="row">
        <button
          type="button"
          className="delete-task"
          aria-haspopup="dialog"
          onClick={() => {
            setFailed(false);
            setOpen(true);
          }}
        >
          <CardIcon name="trash" size={15} />
          {t('Delete task')}
        </button>
      </div>
      {open && (
        <ConfirmationDialog
          className="task-delete-dialog board-task-menu deletion"
          title={t('Delete task?')}
          icon="trash"
          subject={task.title}
          label={t('Confirm deleting {title}', { title: task.title })}
          saving={saving}
          onDismiss={() => setOpen(false)}
          action={
            <button
              type="button"
              className="primary"
              disabled={saving}
              onClick={() => void confirm()}
            >
              <CardIcon name="trash" size={15} />
              {saving ? t('Deleting…') : t('Delete task')}
            </button>
          }
        >
          {task.pendingRequest && (
            <Impact icon="warning">
              {tj(
                'The request to add this task to the “<1>{board}</1>” Workboard will be rejected.',
                { board: task.pendingRequest.boardName },
                emphasis,
              )}
            </Impact>
          )}
          {task.placement ? (
            <Impact icon="board">
              {task.completed
                ? tj(
                    'The task will be removed from the “<1>{board}</1>” Workboard.',
                    { board: task.placement.boardName },
                    emphasis,
                  )
                : tj(
                    'The task will be removed from the “<1>{board}</1>” Workboard without being marked as done.',
                    { board: task.placement.boardName },
                    emphasis,
                  )}
            </Impact>
          ) : (
            !task.completed && (
              <Impact icon="unchanged">{t('The task won’t be marked as done.')}</Impact>
            )
          )}
          <Impact icon="parent">
            {tj(
              'Completing “<1>{item}</1>” will no longer require this task.',
              { item: task.item.title },
              emphasis,
            )}
          </Impact>
          <div className="restore-info">
            <CardIcon name="reset" size={16} />
            <span>{t('You can restore this task with its full history.')}</span>
          </div>
          {failed && error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </ConfirmationDialog>
      )}
    </>
  );
}
