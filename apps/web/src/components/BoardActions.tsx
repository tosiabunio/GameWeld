import { useId, type ComponentProps, type ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import { CardIcon } from './CardIcon.tsx';

export function BoardActionHeader({
  icon,
  title,
  onDismiss,
  dismissDisabled,
  children,
}: {
  icon: ComponentProps<typeof CardIcon>['name'];
  title: string;
  onDismiss?: () => void;
  dismissDisabled?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="actions-head">
      <span className="symbol">
        <CardIcon name={icon} size={19} />
      </span>
      <div className="head-copy">
        <strong>{title}</strong>
        {children}
      </div>
      <button
        type="button"
        className="quiet dismiss"
        aria-label={t('Close')}
        disabled={dismissDisabled}
        onClick={onDismiss}
        data-close-menu={onDismiss ? undefined : true}
      >
        <CardIcon name="close" size={18} />
      </button>
    </div>
  );
}

export function BoardChoice({
  icon,
  label,
  description,
  accessibleName = label,
  autoFocus = false,
  showNext = icon !== 'trash',
  disabled = false,
  onClick,
}: {
  icon: ComponentProps<typeof CardIcon>['name'];
  autoFocus?: boolean;
  showNext?: boolean;
  label: string;
  description: string;
  accessibleName?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const descriptionId = useId();
  return (
    <button
      type="button"
      className={`board-choice ${icon}`}
      autoFocus={autoFocus}
      aria-label={accessibleName}
      aria-describedby={descriptionId}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="symbol">
        <CardIcon name={icon} size={17} />
      </span>
      <span className="action-text">
        <strong>{label}</strong>
        <span id={descriptionId}>{description}</span>
      </span>
      {showNext ? (
        <span className="symbol next">
          <CardIcon name="next" size={16} />
        </span>
      ) : (
        disabled && (
          <span className="symbol lock">
            <CardIcon name="lock" />
          </span>
        )
      )}
    </button>
  );
}
