import type { TaskDetail, UpdateTaskInput } from '@gameweld/domain';
import { useId, useRef, useState } from 'react';
import { t } from '../i18n/index.ts';
import { ActionMenu } from './ActionMenu.tsx';
import { BoardActionHeader } from './BoardActions.tsx';
import { CardIcon } from './CardIcon.tsx';
import { LabelPicker } from './LabelPicker.tsx';
import { TaskDatePicker } from './TaskDatePicker.tsx';
import { LabelChip } from './TaskBadges.tsx';

type Patch = Omit<UpdateTaskInput, 'version'>;

type TaskMetaProps = {
  task: TaskDetail;
  readOnly: boolean;
  onPatch: (input: Patch) => Promise<boolean>;
};

/**
 * What a card says about its task beyond its category: labels, an optional date, and the
 * "blocked" flag. Each applies the moment it is set, like the assignee.
 */
export function TaskMeta({ task, readOnly, onPatch }: TaskMetaProps) {
  return (
    <>
      <div className="field">
        <span className="field-label">{t('Labels')}</span>
        <div className="label-field">
          {task.labels.map((l) => (
            <LabelChip key={l.id} label={l} />
          ))}
          {task.labels.length === 0 && readOnly && <span className="muted small">{t('None')}</span>}
          {!readOnly && <LabelPicker task={task} onPatch={onPatch} />}
        </div>
      </div>
      <div className="field">
        <span className="field-label">{t('Due date')}</span>
        <TaskDatePicker
          title={task.title}
          value={task.dueDate}
          completed={task.completed}
          readOnly={readOnly}
          onCommit={(dueDate) => onPatch({ dueDate })}
        />
      </div>
      <TaskBlock task={task} readOnly={readOnly} onPatch={onPatch} />
    </>
  );
}

const reasonLimit = 500;

function TaskBlock({ task, readOnly, onPatch }: TaskMetaProps) {
  const [busy, setBusy] = useState(false);
  const canBlock = !readOnly && !task.completed && !task.blocked;

  async function update(blocked: boolean, reason = '') {
    if (busy || readOnly || blocked === task.blocked || (blocked && task.completed)) return false;
    setBusy(true);
    try {
      return await onPatch(
        blocked ? { blocked: true, blockedReason: reason.trim() } : { blocked: false },
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="field">
      <span className="field-label">{t('Block status')}</span>
      <div className={'blocked-field' + (task.blocked ? ' active' : '')} aria-busy={busy}>
        <div className="block-row">
          <span className="block-status" aria-live="polite">
            <CardIcon name={task.blocked ? 'blocked' : 'complete'} size={16} />
            {task.blocked ? t('Blocked') : t('Not blocked')}
          </span>
          {task.blocked && !readOnly && (
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() => void update(false)}
            >
              <CardIcon name="unlock" size={15} />
              {t('Unblock')}
            </button>
          )}
          {canBlock && (
            <BlockMenu title={task.title} busy={busy} onBlock={(reason) => update(true, reason)} />
          )}
        </div>
        {task.blocked && (
          <div className={'block-reason' + (task.blockedReason ? '' : ' empty')}>
            {task.blockedReason || t('No reason provided.')}
          </div>
        )}
      </div>
    </div>
  );
}

function BlockMenu({
  title,
  busy,
  onBlock,
}: {
  title: string;
  busy: boolean;
  onBlock: (reason: string) => Promise<boolean>;
}) {
  const [reason, setReason] = useState('');
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const id = useId();

  async function submit() {
    if (busy) return;
    setFailed(false);
    // A successful patch replaces this menu with the Unblock button.
    if (!(await onBlock(reason))) setFailed(true);
  }

  return (
    <ActionMenu
      label={t('Block…')}
      triggerClassName="quiet"
      triggerContent={
        <>
          <CardIcon name="blocked" size={15} />
          {t('Block…')}
        </>
      }
      triggerProps={{ disabled: busy }}
      popoverClassName="block-popover board-actions options-popover"
      onOpen={() => input.current?.focus({ preventScroll: true })}
      onClose={() => {
        if (busy) return;
        setReason('');
        setFailed(false);
      }}
    >
      <BoardActionHeader icon="blocked" title={t('Block task')}>
        <span title={title}>{title}</span>
      </BoardActionHeader>
      <div className="actions-body">
        <div className="block-caption">
          <label htmlFor={id}>
            <strong>{t('Reason', undefined, 'task block')}</strong> <span>{t('(optional)')}</span>
          </label>
          <span>
            {reason.length} / {reasonLimit}
          </span>
        </div>
        <textarea
          id={id}
          ref={input}
          value={reason}
          maxLength={reasonLimit}
          disabled={busy}
          placeholder={t('What is the team waiting for?')}
          aria-describedby={id + '-note'}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <div className="block-note" id={id + '-note'}>
          <CardIcon name="team" size={16} />
          <span>{t('Your team will see the reason in the task details.')}</span>
        </div>
        {failed && (
          <p className="error small" role="alert">
            {t('Could not block the task. Please try again.')}
          </p>
        )}
      </div>
      <div className="action-foot">
        <button type="button" data-close-menu disabled={busy}>
          {t('Cancel')}
        </button>
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => void submit()}
          aria-keyshortcuts="Control+Enter Meta+Enter"
        >
          <CardIcon name="blocked" size={15} />
          {t('Block task', undefined, 'action')}
        </button>
      </div>
    </ActionMenu>
  );
}
