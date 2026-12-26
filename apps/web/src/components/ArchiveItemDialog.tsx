import type { BacklogItem, Task } from '@gameweld/domain';
import { useState } from 'react';
import { Link } from 'react-router';
import { t, tj } from '../i18n/index.ts';
import { useTaskLinks } from '../taskLinks.ts';
import type { useBreakdownTasks } from '../useBreakdownTasks.ts';
import { CardIcon } from './CardIcon.tsx';
import { ArchiveProgress, ConfirmationDialog, Impact } from './ConfirmationDialog.tsx';
import { LoadError } from './LoadError.tsx';

const emphasis = { 1: (name: string) => <strong>{name}</strong> };

export function ArchiveItemDialog({
  item,
  taskList,
  error,
  onArchive,
  onShowTasks,
  onDismiss,
}: {
  item: BacklogItem;
  taskList: ReturnType<typeof useBreakdownTasks>;
  error: string | null;
  onArchive: () => Promise<boolean>;
  onShowTasks: () => void;
  onDismiss: () => void;
}) {
  const links = useTaskLinks(item.projectId);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const { tasks, loading, loadFailed, reload } = taskList;
  const active = tasks?.filter((task) => !task.archived) ?? [];
  // A task placed as an exception also blocks archiving an out-of-scope item.
  const blockers = active.filter((task) => task.placement && !task.completed);
  const blocked = blockers.length > 0;
  const unavailable = !tasks || loadFailed;
  const title = blocked ? t('Archiving blocked') : t('Archive item?');

  async function archive() {
    if (saving || loading || unavailable || blocked) return;
    setSaving(true);
    setFailed(false);
    try {
      if (!(await onArchive())) {
        setFailed(true);
        await reload();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <ConfirmationDialog
      className={'item-archive-dialog ' + (blocked ? 'has-blockers' : 'archive')}
      icon={blocked ? 'warning' : 'archive'}
      title={title}
      subject={item.title}
      label={t('{action} {title}', { action: title, title: item.title })}
      saving={saving}
      onDismiss={onDismiss}
      cancelLabel={blocked || unavailable ? t('Close') : t('Cancel')}
      action={
        unavailable ? null : blocked ? (
          <button type="button" className="primary" disabled={saving} onClick={onShowTasks}>
            <CardIcon name="list" size={15} />
            {t('Show tasks')}
          </button>
        ) : (
          <button
            type="button"
            className="primary"
            disabled={saving || loading}
            onClick={() => void archive()}
          >
            <CardIcon name="archive" size={15} />
            {saving ? t('Archiving…') : t('Archive item')}
          </button>
        )
      }
    >
      {loadFailed && !loading ? (
        <LoadError message={t('Could not load the tasks')} retry={() => void reload()} />
      ) : unavailable ? (
        <span role="status">{t('Loading…')}</span>
      ) : blocked ? (
        <>
          <Impact icon="board">
            {tj(
              'First, finish these tasks or remove them from the “<1>{board}</1>” Workboard.',
              { board: blockers[0]!.placement!.boardName },
              emphasis,
            )}
          </Impact>
          <ul className="archive-blockers">
            {blockers.map((task) => (
              <li key={task.id}>
                <Link {...links.link(task.id)} onClick={onDismiss}>
                  <CardIcon name="todo" size={14} />
                  {task.title}
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <ArchiveEffects item={item} tasks={active} />
      )}
      {failed && error && !blocked && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </ConfirmationDialog>
  );
}

function ArchiveEffects({ item, tasks }: { item: BacklogItem; tasks: Task[] }) {
  const total = tasks.length;
  const completed = tasks.filter((task) => task.completed).length;
  const requests = tasks.filter((task) => task.pendingRequest);
  return (
    <>
      <Impact icon="parent">{t('This item will be hidden from the Backlog.')}</Impact>
      {item.activeBoard ? (
        <Impact icon="board">
          {tj(
            'The item and its cards will be removed from the “<1>{board}</1>” Workboard.',
            { board: item.activeBoard.name },
            emphasis,
          )}
        </Impact>
      ) : (
        tasks.some((task) => task.placement) && (
          <Impact icon="board">
            {t('Any cards still on the active Workboard will be removed.')}
          </Impact>
        )
      )}
      {requests.length > 0 && (
        <Impact icon="warning">
          {requests.length === 1
            ? tj(
                'The request to add a task to the “<1>{board}</1>” Workboard will be rejected.',
                { board: requests[0]!.pendingRequest!.boardName },
                emphasis,
              )
            : t('All pending requests for these tasks will be rejected ({count}).', {
                count: requests.length,
              })}
        </Impact>
      )}
      {total > 0 && <ArchiveProgress total={total} completed={completed} />}
      <div className="restore-info">
        <CardIcon name="reset" size={16} />
        <span>
          {total
            ? t('You can restore this item with its tasks and history.')
            : t('You can restore this item with its history.')}
        </span>
      </div>
    </>
  );
}
