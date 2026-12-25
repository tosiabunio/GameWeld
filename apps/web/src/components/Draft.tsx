import { useState } from 'react';
import { useDraftSlot, useLocalSave } from '../localDraft.ts';
import { t } from '../i18n/index.ts';

interface Conflict {
  label: string;
  saved: string;
  keep: () => void;
  take: () => void;
}

/**
 * Only edited fields have local state. Their base is the value at first edit (or the
 * last explicit choice). The rest follow the latest server version used for PATCH.
 * Key the owning form by record id so a draft cannot travel to another record.
 */
export function useDraft<T extends Record<string, string | number | boolean>>(
  scope: string,
  readOnly: boolean,
  current: T,
  labels: Record<keyof T, string>,
) {
  type Edits = { [K in keyof T]?: { base: T[K]; value: T[K] } };
  const slot = useDraftSlot(scope, !readOnly);
  const [edits, setEdits] = useState<Edits>(() => {
    const data = slot.initial;
    if (!data || typeof data !== 'object') return {};
    const restored: Edits = {};
    for (const key of Object.keys(current) as (keyof T)[]) {
      const field = (data as Edits)[key];
      if (
        field &&
        typeof field.base === typeof current[key] &&
        typeof field.value === typeof current[key]
      ) {
        restored[key] = field;
      }
    }
    return restored;
  });
  const values = { ...current };
  const patch: Partial<T> = {};
  const conflicts: Conflict[] = [];

  function change<K extends keyof T>(key: K, value: T[K], base = edits[key]?.base ?? current[key]) {
    setEdits((prev) => ({ ...prev, [key]: { base, value } }));
  }

  // When both writers converge, release the field so a later server change follows
  // automatically. Reconcile during render so submit can never see a stale conflict flag.
  let matched: Edits | undefined;
  for (const key of Object.keys(current) as (keyof T)[]) {
    const edit = edits[key];
    if (!edit) continue;
    if (edit.value === current[key]) {
      matched ??= { ...edits };
      delete matched[key];
      continue;
    }
    values[key] = edit.value;
    patch[key] = edit.value;
    if (edit.base !== current[key]) {
      conflicts.push({
        label: labels[key],
        saved: String(current[key]),
        keep: () => change(key, edit.value, current[key]),
        take: () => change(key, current[key]),
      });
    }
  }
  if (matched) setEdits(matched);
  const dirty = Object.keys(patch).length > 0;
  const local = useLocalSave(slot, dirty && !readOnly ? edits : null);
  return { values, change, patch, dirty, conflicts, local, reset: () => setEdits({}) };
}

export function DraftConflicts({ conflicts }: { conflicts: Conflict[] }) {
  return conflicts.map(({ label, saved, keep, take }) => (
    <div key={label} className="draft-conflict" role="alert">
      <strong>{t('{field} changed while you were editing.', { field: label })}</strong>
      <div>{t('Saved version')}</div>
      <blockquote>{saved || t('(empty)')}</blockquote>
      <div className="row">
        <button type="button" onClick={keep}>
          {t('Keep my draft')}
        </button>
        <button type="button" onClick={take}>
          {t('Use saved version')}
        </button>
      </div>
    </div>
  ));
}
