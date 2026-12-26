import { TASK_CATEGORIES, TASK_CATEGORY_LABELS, type TaskCategory } from '@gameweld/domain';
import { useId, useRef, type KeyboardEvent } from 'react';
import { t } from '../i18n/index.ts';
import { ActionMenu, type ActionMenuHandle } from './ActionMenu.tsx';
import { BoardActionHeader } from './BoardActions.tsx';
import { CardIcon } from './CardIcon.tsx';

const examples: Record<TaskCategory, string> = {
  code: 'Game mechanics, systems and tools.',
  assets: 'Art, models, animation and sound.',
  content: 'Levels, dialogue and game balance.',
};

/** Choosing a category only changes the task draft. The task editor owns Save and Cancel. */
export function TaskCategoryPicker({
  value,
  title,
  placed,
  disabled,
  onChange,
}: {
  value: TaskCategory;
  title: string;
  placed: boolean;
  disabled: boolean;
  onChange: (value: TaskCategory) => void;
}) {
  const menu = useRef<ActionMenuHandle>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const id = useId();
  const label = t('Category') + ' · ' + t(TASK_CATEGORY_LABELS[value]);
  const className = 'category-trigger hue-' + value;
  const content = (
    <>
      <CardIcon name={value} size={17} />
      <span>{t(TASK_CATEGORY_LABELS[value])}</span>
      <CardIcon name={placed || disabled ? 'lock' : 'down'} size={15} />
    </>
  );

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
    const index = buttons.findIndex((button) => button === event.target);
    if (index < 0) return;
    let next: number;
    switch (event.key) {
      case 'ArrowDown':
        next = (index + 1) % buttons.length;
        break;
      case 'ArrowUp':
        next = (index + buttons.length - 1) % buttons.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = buttons.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    buttons[next]?.focus();
  }

  return (
    <>
      <div className="category-property">
        <span className="field-label">{t('Category')}</span>
        {placed || disabled ? (
          <button
            type="button"
            className={className}
            disabled
            aria-label={label}
            aria-describedby={placed ? id : undefined}
          >
            {content}
          </button>
        ) : (
          <ActionMenu
            ref={menu}
            label={label}
            triggerContent={content}
            triggerProps={{ 'aria-haspopup': 'menu' }}
            triggerClassName={className}
            popoverClassName="category-popover board-actions options-popover"
            onOpen={() => selected.current?.focus({ preventScroll: true })}
          >
            <BoardActionHeader icon="kinds" title={t('Task category')}>
              <span title={title}>{title}</span>
            </BoardActionHeader>
            <div
              className="actions-body"
              role="menu"
              aria-label={t('Task category')}
              onKeyDown={navigate}
            >
              {TASK_CATEGORIES.map((category) => {
                const current = value === category;
                const name = t(TASK_CATEGORY_LABELS[category]);
                const descriptionId = id + '-' + category;
                return (
                  <button
                    key={category}
                    type="button"
                    role="menuitemradio"
                    aria-label={name}
                    aria-checked={current}
                    aria-describedby={descriptionId}
                    tabIndex={current ? 0 : -1}
                    ref={current ? selected : null}
                    className={'quiet category-option hue-' + category}
                    onClick={() => {
                      menu.current?.close();
                      if (!current) onChange(category);
                    }}
                  >
                    <span className="symbol">
                      <CardIcon name={category} size={18} />
                    </span>
                    <span className="action-text">
                      <strong>{name}</strong>
                      <span id={descriptionId}>{t(examples[category])}</span>
                    </span>
                    {current && (
                      <span className="symbol check">
                        <CardIcon name="done" size={16} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="action-foot">
              <span className="symbol">
                <CardIcon name="info" size={16} />
              </span>
              <span>{t('Save the task to apply the change.')}</span>
            </div>
          </ActionMenu>
        )}
      </div>
      {placed && (
        <div id={id} className="category-hint">
          <CardIcon name="info" size={15} />
          <span>{t('The category is locked while this task is on a Workboard.')}</span>
        </div>
      )}
    </>
  );
}
