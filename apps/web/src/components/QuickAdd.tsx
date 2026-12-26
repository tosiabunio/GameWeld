import {
  CATEGORY_LABELS,
  TASK_CATEGORY_LABELS,
  type MoscowCategory,
  type TaskCategory,
} from '@gameweld/domain';
import { useState, type SubmitEvent } from 'react';
import { t } from '../i18n/index.ts';
import { useDraftSlot, useLocalSave } from '../localDraft.ts';
import { CardIcon } from './CardIcon.tsx';
import { DraftStatus } from './DraftStatus.tsx';

const titleLimit = 500;

export function QuickAdd({
  taskCategory,
  priority,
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
} & (
  | { taskCategory: TaskCategory; priority?: never }
  | { priority: MoscowCategory; taskCategory?: never }
)) {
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
  const hasTitle = title.trim().length > 0;
  const collapsed = priority && !hasTitle;
  const stamp = priority && (
    <span className="item-stamp" aria-hidden="true">
      {priority.charAt(0).toUpperCase()}
    </span>
  );
  return (
    <form
      className={`add-item quick-add${priority ? ' new-backlog' : ''}${collapsed ? ' at-rest' : ''}`}
      aria-label={label}
      onSubmit={submit}
    >
      {collapsed ? (
        stamp
      ) : (
        <div className="quick-head">
          <strong>{priority ? t('New item') : t('New task')}</strong>
          {priority ? (
            <span className="item-tag">
              {stamp}
              {t(CATEGORY_LABELS[priority])}
            </span>
          ) : (
            <span className="quick-tag">
              <CardIcon name={taskCategory} size={14} />
              {t(TASK_CATEGORY_LABELS[taskCategory])}
            </span>
          )}
        </div>
      )}
      {hasTitle && (
        <span className="quick-caption">
          {t('Title')}
          <span className="quick-count" aria-hidden="true">
            {title.length} / {titleLimit}
          </span>
        </span>
      )}
      <div className={hasTitle ? 'quick-fields' : 'quick-fields empty'}>
        <div className="quick-title">
          <textarea
            aria-label={field}
            value={title}
            placeholder={placeholder}
            rows={1}
            maxLength={titleLimit}
            readOnly={saving}
            enterKeyHint="done"
            onChange={(e) => setTitle(e.target.value.replace(/[\r\n]+/g, ' '))}
            onKeyDown={(e) => {
              // Enter can also confirm an IME candidate, even after compositionend in WebKit.
              if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)
                return;
              e.preventDefault();
              if (!e.repeat) e.currentTarget.form?.requestSubmit();
            }}
          />
          <span aria-hidden="true">{title}</span>
        </div>
        <div className="quick-foot">
          {hasTitle && <DraftStatus draft={local} variant="quick" />}
          <button type="submit" className="primary" disabled={saving || !hasTitle}>
            <CardIcon name="add" size={15} />
            {t('Add')}
          </button>
        </div>
      </div>
    </form>
  );
}
