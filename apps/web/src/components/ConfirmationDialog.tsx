import { useId, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import { BoardActionHeader } from './BoardActions.tsx';
import { CardIcon } from './CardIcon.tsx';

type Icon = ComponentProps<typeof CardIcon>['name'];

export function Impact({ icon, children }: { icon: Icon; children: ReactNode }) {
  return (
    <div className={'impact ' + icon}>
      <span className="symbol">
        <CardIcon name={icon} size={16} />
      </span>
      <span>{children}</span>
    </div>
  );
}

export function ConfirmationDialog({
  className,
  icon,
  title,
  subject,
  label,
  saving,
  onDismiss,
  children,
  action,
  cancelLabel,
}: {
  className: string;
  icon: Icon;
  title: string;
  subject: string;
  label: string;
  saving: boolean;
  onDismiss: () => void;
  children: ReactNode;
  action: ReactNode;
  cancelLabel?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const description = useId();
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    cancel.current?.focus({ preventScroll: true });
    return () => element.close();
  }, []);

  function dismiss() {
    if (!saving) onDismiss();
  }

  return (
    <dialog
      ref={dialog}
      className={'confirmation-dialog action-popover options-popover board-actions ' + className}
      aria-label={label}
      aria-describedby={description}
      aria-busy={saving}
      onCancel={(event) => {
        // Escape dismisses only this dialog, even when opened over task details.
        event.stopPropagation();
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <BoardActionHeader icon={icon} title={title} onDismiss={dismiss} dismissDisabled={saving}>
        <span className="task-name">{subject}</span>
      </BoardActionHeader>
      <div className="actions-body" id={description}>
        {children}
      </div>
      <div className="action-foot">
        <button type="button" ref={cancel} disabled={saving} onClick={dismiss}>
          {cancelLabel ?? t('Cancel')}
        </button>
        {action}
      </div>
    </dialog>
  );
}

export function ArchiveProgress({ completed, total }: { completed: number; total: number }) {
  return (
    <div className={completed === total ? 'archive-stats complete' : 'archive-stats'}>
      <div className="archive-count">
        <span>{t('Completed tasks')}</span>
        <strong>{t('{count} of {total}', { count: completed, total })}</strong>
      </div>
      <progress aria-hidden="true" value={completed} max={total} />
    </div>
  );
}
