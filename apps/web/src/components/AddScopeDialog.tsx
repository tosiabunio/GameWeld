import type { BacklogItem, ScopeSummary, Task } from '@gameweld/domain';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api.ts';
import { t } from '../i18n/index.ts';
import { useProject } from '../pages/ProjectPage.tsx';
import { CardIcon } from './CardIcon.tsx';
import { ConfirmationDialog, Impact } from './ConfirmationDialog.tsx';
import { LoadError } from './LoadError.tsx';
import { ScopeMeter } from './ScopeMeter.tsx';

// Follow the placement rules of addToScope. Completed cards are counted only once.
function summarize(tasks: Task[], boardId: string) {
  let added = 0,
    placed = 0,
    completed = 0,
    pending = 0;
  for (const task of tasks) {
    if (task.archived) continue;
    if (task.completed) completed++;
    else if (!task.placement) {
      added++;
      if (task.pendingRequest) pending++;
    } else if (task.placement.boardId === boardId) placed++;
  }
  return { added, placed, completed, pending };
}

function ScopeStat({
  icon,
  count,
  label,
  description,
}: {
  icon: 'parent' | 'board' | 'complete';
  count: number;
  label: string;
  description?: string;
}) {
  if (!count) return null;
  return (
    <div className={'scope-add-stat' + (icon === 'parent' ? ' new' : '')}>
      <CardIcon name={icon} size={16} />
      <strong>{label}</strong>
      <span className="scope-qty">{count}</span>
      {description && <span className="scope-add-desc">{description}</span>}
    </div>
  );
}

function ScopeImpact({ added, placed, completed, pending }: ReturnType<typeof summarize>) {
  return (
    <>
      <ScopeStat
        icon="parent"
        count={added}
        label={t('New cards')}
        description={t('Each will go to the To Do column for its category.')}
      />
      <ScopeStat
        icon="board"
        count={placed}
        label={t('Already on the Workboard')}
        description={
          placed === 1
            ? t('The card will stay in its column and lose the “Out of scope” label.')
            : t('The cards will stay in their columns and lose the “Out of scope” label.')
        }
      />
      <ScopeStat icon="complete" count={completed} label={t('Completed tasks')} />
      {!added && !placed && !completed && (
        <div className="impact">{t('This item has no tasks yet.')}</div>
      )}
      {pending > 0 && (
        <div className="scope-add-note pending">
          <CardIcon name="warning" size={15} />
          {pending === 1
            ? t('The pending request to add a task will be approved automatically.')
            : t('Pending requests will be approved automatically ({count}).', { count: pending })}
        </div>
      )}
      <div className="restore-info">
        <CardIcon name="info" size={16} />
        <span>{t('Tasks added later in Breakdown will also appear on the Workboard.')}</span>
      </div>
    </>
  );
}

export function AddScopeDialog({
  board,
  item,
  error,
  onAdd,
  onDismiss,
}: {
  board: ScopeSummary;
  item: BacklogItem;
  error: string | null;
  onAdd: () => Promise<boolean>;
  onDismiss: () => void;
}) {
  const { project, dataVersion } = useProject();
  const navigate = useNavigate();
  const slots = board.scopeLimit - board.counts.scopeItems;
  const full = slots <= 0;
  const next = board.nextEligible;
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [details, setDetails] = useState<ReturnType<typeof summarize> | 'error' | null>(null);

  useEffect(() => {
    let current = true;
    setDetails(null);
    if (!full) {
      void api.tasks(project.id, item.id).then(
        (tasks) => {
          if (current) setDetails(summarize(tasks, board.id));
        },
        () => {
          if (current) setDetails('error');
        },
      );
    }
    return () => {
      current = false;
    };
  }, [project.id, item.id, board.id, full, dataVersion, retry]);

  async function confirm() {
    if (saving || full || !details || details === 'error') return;
    setSaving(true);
    setFailed(false);
    try {
      if (await onAdd()) onDismiss();
      else setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <ConfirmationDialog
      className={'scope-add-dialog' + (full ? ' has-blockers' : '')}
      title={full ? t('Scope is full') : t('Add to scope?')}
      subject={item.title}
      label={full ? t('Scope is full') : t('Add {title} to scope', { title: item.title })}
      icon={full ? 'lock' : 'add'}
      saving={saving}
      cancelLabel={full ? t('Close') : t('Cancel')}
      onDismiss={onDismiss}
      action={
        full ? (
          <button
            type="button"
            className="primary"
            disabled={saving}
            onClick={() => void navigate('/projects/' + project.id + '/board')}
          >
            <CardIcon name="board" size={15} />
            {t('Open Workboard')}
          </button>
        ) : (
          <button
            type="button"
            className="primary"
            disabled={saving || !details || details === 'error'}
            onClick={() => void confirm()}
          >
            <CardIcon name="add" size={15} />
            {saving ? t('Adding…') : t('Add to scope')}
          </button>
        )
      }
    >
      <ScopeMeter board={board} change={full ? 0 : 1} />
      {full ? (
        <Impact icon="warning">
          {t('To add this item, first remove another item from the Workboard scope.')}
        </Impact>
      ) : (
        <>
          {slots === 1 ? (
            <div className="scope-add-note">
              <CardIcon name="warning" size={15} />
              {t('This is the last available slot.')}
            </div>
          ) : next?.id === item.id ? (
            <div className="scope-add-note next">
              <CardIcon name="complete" size={15} />
              {t('Next in priority order')}
            </div>
          ) : (
            next && (
              <div className="scope-add-note">
                <CardIcon name="list" size={15} />
                {t('“{title}” has higher priority.', { title: next.title })}
              </div>
            )
          )}
          {details === 'error' ? (
            <LoadError
              small
              message={t('Could not load the tasks')}
              retry={() => setRetry((n) => n + 1)}
            />
          ) : details ? (
            <ScopeImpact {...details} />
          ) : (
            <div role="status">{t('Loading…')}</div>
          )}
        </>
      )}
      {failed && error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </ConfirmationDialog>
  );
}
