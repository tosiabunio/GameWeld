import { useState, type SubmitEvent } from 'react';
import { t } from '../i18n/index.ts';
import { useDraftSlot, useLocalSave } from '../localDraft.ts';
import { DraftStatus } from './DraftStatus.tsx';

export function QuickAdd({
  scope,
  label,
  field,
  placeholder,
  onAdd,
}: {
  scope: string;
  label: string;
  field: string;
  placeholder: string;
  onAdd: (title: string) => Promise<boolean>;
}) {
  const slot = useDraftSlot(scope, true);
  const [title, setTitle] = useState(typeof slot.initial === 'string' ? slot.initial : '');
  const [saving, setSaving] = useState(false);
  const local = useLocalSave(slot, title.trim() ? title : null);
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (saving || !title.trim()) return;
    setSaving(true);
    try {
      if (await onAdd(title.trim())) {
        slot.discard();
        setTitle('');
      }
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <form className="add-item" onSubmit={submit} aria-label={label}>
        <input
          value={title}
          readOnly={saving}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={placeholder}
          aria-label={field}
          maxLength={500}
        />
        <button type="submit" disabled={saving || !title.trim()}>
          {t('Add')}
        </button>
      </form>
      {title.trim() && (local.restored || !local.saved) && <DraftStatus draft={local} />}
    </>
  );
}
