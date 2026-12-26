import type { Task } from '@gameweld/domain';
import { t } from '../i18n/index.ts';
import { CardIcon } from './CardIcon.tsx';

// Columns can be renamed. Only the decoration depends on the name, never the task state.
function columnStyle(name: string) {
  if (/^(to do|do zrobienia)( · |$)/i.test(name)) return 'todo';
  if (/^(review|in review|check in game|do sprawdzenia|do przeglądu)$/i.test(name)) return 'review';
  return 'progress';
}

export function CardStatus({
  task,
  activeBoardId,
}: {
  task: Task;
  /** Omit on My tasks, where each card must identify its own board. */
  activeBoardId?: string | null;
}) {
  if (task.archived) return <TaskStatus task={task} />;
  if (task.completed)
    return (
      <span className="badge done">
        <CardIcon name="done" />
        {t('Complete')}
      </span>
    );
  const placement = task.placement;
  const showBoard = activeBoardId === undefined;
  if (
    !placement ||
    (!showBoard && (placement.boardId !== activeBoardId || placement.enteredAsException))
  ) {
    return <TaskStatus task={task} />;
  }
  const icon = columnStyle(placement.columnName);
  const fullName = t('On {board} · {column}', {
    board: placement.boardName,
    column: placement.columnName,
  });
  return (
    <>
      <span className={`badge placement-${icon}`} title={fullName}>
        <CardIcon name={icon} />
        <span className="sr-only">{fullName}</span>
        <span aria-hidden="true">{placement.columnName}</span>
      </span>
      {placement.enteredAsException && <span className="badge warn">{t('Out of scope')}</span>}
      {showBoard && (
        <span className="card-board muted" aria-hidden="true">
          <CardIcon name="board" />
          {placement.boardName}
        </span>
      )}
    </>
  );
}

/** Section 7: each task shows whether it is unplaced, on a Workboard, or complete. */
export function TaskStatus({ task }: { task: Task }) {
  if (task.archived) return <span className="badge warn">{t('Deleted')}</span>;
  if (task.completed) return <span className="badge done">{t('Complete')}</span>;
  if (task.placement) {
    return (
      <span className="badge">
        <CardIcon name="board" />
        {t('On {board} · {column}', {
          board: task.placement.boardName,
          column: task.placement.columnName,
        })}
        {task.placement.enteredAsException ? t(' · Out of scope') : ''}
      </span>
    );
  }
  return <span className="badge neutral">{t('Unplaced')}</span>;
}
