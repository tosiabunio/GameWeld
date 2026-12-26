import { t } from '../i18n/index.ts';
import type { DraftHandle } from '../localDraft.ts';
import { CardIcon } from './CardIcon.tsx';

type Variant = 'default' | 'compact' | 'quick' | 'comment';
type Status = 'failed' | 'restored' | 'saved';

function message(status: Status, variant: Variant) {
  if (variant === 'comment') {
    const [title, detail] =
      status === 'failed'
        ? [t('Draft not saved'), t('Keep this page open')]
        : status === 'restored'
          ? [t('Draft restored'), t('Only in this browser')]
          : [t('Draft saved'), t('Locally for 7 days')];
    return (
      <span className="composer-note">
        <strong>{title}</strong> <span>{detail}</span>
      </span>
    );
  }
  if (variant === 'quick') {
    if (status === 'failed') return t('Draft not saved. Keep this page open.');
    if (status === 'saved') return t('Draft saved locally for 7 days');
    return t('Draft restored from this browser');
  }
  if (status === 'failed') return t('Draft not saved on this device. Keep this page open.');
  if (status === 'saved') return t('Draft saved in this browser for 7 days.');
  return variant === 'compact'
    ? t('Draft restored from this browser. Changes are local.')
    : t('Draft restored from this browser. Changes have not been sent to the server.');
}

export function DraftStatus({
  draft,
  variant = 'default',
}: {
  draft: DraftHandle;
  variant?: Variant;
}) {
  const compact = variant !== 'default';
  const status = !draft.saved ? 'failed' : draft.restored ? 'restored' : 'saved';
  const className =
    variant === 'comment'
      ? `composer-draft ${status}`
      : compact
        ? `compact-draft ${status}`
        : draft.saved
          ? 'small muted'
          : 'small error';
  return (
    <p className={className} aria-live="polite" data-testid="draft-status">
      {compact && (
        <CardIcon
          name={status === 'failed' ? 'warning' : status === 'restored' ? 'reset' : 'complete'}
          size={15}
        />
      )}
      {message(status, variant)}
    </p>
  );
}
