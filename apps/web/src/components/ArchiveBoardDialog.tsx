import type { BoardView } from '@gameweld/domain';
import { t } from '../i18n/index.ts';
import { CardIcon } from './CardIcon.tsx';
import { ArchiveProgress, ConfirmationDialog, Impact } from './ConfirmationDialog.tsx';

export function ArchiveBoardDialog({
  board,
  saving,
  error,
  onDismiss,
  onConfirm,
}: {
  board: BoardView;
  saving: boolean;
  error: string | null;
  onDismiss: () => void;
  onConfirm: () => void;
}) {
  const { placedTasks, unfinishedTasks, pendingRequests } = board.counts;
  const completed = placedTasks - unfinishedTasks;
  return (
    <ConfirmationDialog
      className="board-archive-dialog archive"
      title={t('Archive Workboard?')}
      icon="archive"
      subject={board.name}
      label={t('{action} {title}', { action: t('Archive Workboard?'), title: board.name })}
      saving={saving}
      onDismiss={onDismiss}
      action={
        <button type="button" className="primary" disabled={saving} onClick={onConfirm}>
          <CardIcon name="archive" size={15} />
          {saving
            ? t('Archiving…')
            : unfinishedTasks > 0
              ? t('Return tasks and archive')
              : t('Archive Workboard')}
        </button>
      }
    >
      {placedTasks > 0 ? (
        <ArchiveProgress total={placedTasks} completed={completed} />
      ) : (
        <Impact icon="board">{t('There are no tasks on this Workboard.')}</Impact>
      )}
      {unfinishedTasks > 0 && (
        <ArchiveChange
          icon="withdraw"
          count={unfinishedTasks}
          title={t('Unfinished tasks')}
          detail={t('These will return to Breakdown without being marked complete.')}
        />
      )}
      {pendingRequests > 0 && (
        <ArchiveChange
          icon="inbox"
          count={pendingRequests}
          title={t('Pending requests')}
          detail={t('These will be rejected with the note “Workboard archived”.')}
        />
      )}
      <div className="restore-info">
        <CardIcon name="lock" size={16} />
        <span>
          {completed > 0
            ? t(
                'Completed cards will stay on the Workboard. The archived Workboard will be read-only.',
              )
            : t('After archiving, the Workboard will be read-only.')}
        </span>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </ConfirmationDialog>
  );
}

function ArchiveChange({
  icon,
  count,
  title,
  detail,
}: {
  icon: 'withdraw' | 'inbox';
  count: number;
  title: string;
  detail: string;
}) {
  return (
    <div className={'archive-change ' + icon}>
      <CardIcon name={icon} size={17} />
      <div className="change-copy">
        <div className="change-heading">
          <strong>{title}</strong>
          <span className="value">{count}</span>
        </div>
        <div className="consequence">{detail}</div>
      </div>
    </div>
  );
}
