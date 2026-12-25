import { t } from '../i18n/index.ts';
import type { DraftHandle } from '../localDraft.ts';

export function DraftStatus({ draft }: { draft: DraftHandle }) {
  return (
    <p
      aria-live="polite"
      className={draft.saved ? 'small muted' : 'small error'}
      data-testid="draft-status"
    >
      {!draft.saved
        ? t('Draft not saved on this device. Keep this page open.')
        : draft.restored
          ? t('Draft restored from this browser. Changes have not been sent to the server.')
          : t('Draft saved in this browser for 7 days.')}
    </p>
  );
}
