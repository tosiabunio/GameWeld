import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { LocaleContext, formatDate, t, tp } from '../i18n/index.ts';
import { useLocalDay } from '../localDay.tsx';
import { inputDate, monthDays, offsetDay, offsetMonth, readDate, weekday } from '../taskDates.ts';
import { ActionMenu, type ActionMenuHandle } from './ActionMenu.tsx';
import { BoardActionHeader } from './BoardActions.tsx';
import { CardIcon } from './CardIcon.tsx';
import { daysUntil } from './TaskBadges.tsx';

type DateProps = {
  title: string;
  value: string | null;
  completed: boolean;
  onCommit: (day: string | null) => Promise<boolean>;
};

function dateLabel(day: string, options: Intl.DateTimeFormatOptions) {
  return formatDate(day, { ...options, timeZone: 'UTC' });
}

function DueBadge({ left }: { left: number | null }) {
  if (left === null) return null;
  const n = Math.abs(left);
  const vars = { n, days: tp(n, 'day') };
  const text =
    left < 0
      ? t('{n} {days} overdue', vars)
      : left === 0
        ? t('Today')
        : left === 1
          ? t('Tomorrow')
          : t('In {n} {days}', vars);
  return (
    <span className={'date-badge' + (left < 0 ? ' late' : left <= 1 ? ' soon' : '')}>{text}</span>
  );
}

export function TaskDatePicker({ readOnly, ...props }: DateProps & { readOnly: boolean }) {
  const { value, completed, onCommit } = props;
  const today = useLocalDay();
  const menu = useRef<ActionMenuHandle>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const left = value && !completed ? daysUntil(value, today) : null;
  const text = value
    ? dateLabel(value, { day: 'numeric', month: 'short', year: 'numeric' })
    : readOnly
      ? t('None')
      : t('Set due date');
  const face = (
    <>
      <CardIcon name={left !== null && left < 0 ? 'overdue' : 'calendar'} size={16} />
      <span className="date-text">{text}</span>
      <DueBadge left={left} />
      {!readOnly && <CardIcon name="down" size={15} />}
    </>
  );
  const className =
    'date-field' + (value ? '' : ' empty') + (left !== null && left < 0 ? ' late' : '');
  if (readOnly) return <div className={className}>{face}</div>;

  async function commit(day: string | null) {
    if (busy || day === value) return true;
    setBusy(true);
    try {
      return await onCommit(day);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ActionMenu
      ref={menu}
      label={t('Due date')}
      triggerClassName={className}
      triggerProps={{ title: text, disabled: busy && !open }}
      triggerContent={face}
      popoverClassName="task-calendar board-actions options-popover"
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
    >
      {open && (
        <Calendar
          {...props}
          onCommit={commit}
          today={today}
          busy={busy}
          close={() => menu.current?.close()}
        />
      )}
    </ActionMenu>
  );
}

function Calendar({
  title,
  value,
  completed,
  onCommit,
  today,
  busy,
  close,
}: DateProps & {
  today: string;
  busy: boolean;
  close: () => void;
}) {
  const { lang } = useContext(LocaleContext);
  const [cursor, setCursor] = useState(value ?? today);
  const [text, setText] = useState(inputDate(value, lang));
  const [invalid, setInvalid] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(true);
  const latest = useRef(value);
  latest.current = value;
  const pending = useRef<{ timer?: ReturnType<typeof setTimeout>; save: () => void } | null>(null);
  const parsed = readDate(text, lang);
  const selected = parsed === undefined ? value : parsed;
  const left = selected && !completed ? daysUntil(selected, today) : null;
  const days = monthDays(cursor);
  const month = dateLabel(cursor, { month: 'long', year: 'numeric' });
  const fullDate = new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeZone: 'UTC' });
  const shortcuts = [
    [today, t('Today')],
    [offsetDay(today, 1), t('Tomorrow')],
    [offsetDay(today, 7), t('In a week')],
  ] as const;

  useEffect(() => {
    setText(inputDate(value, lang));
    setCursor(value ?? today);
    setInvalid(false);
  }, [value, lang]);

  useLayoutEffect(() => {
    if (moveFocus.current) {
      grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus();
      moveFocus.current = false;
    }
  }, [cursor]);

  function cancel() {
    clearTimeout(pending.current?.timer);
    pending.current = null;
  }

  function flush() {
    const edit = pending.current;
    cancel();
    edit?.save();
  }

  // Closing the popover also commits a complete typed date, like the board's date field.
  useEffect(() => flush, []);

  function typeDate(next: string) {
    cancel();
    setText(next);
    const day = readDate(next, lang);
    setInvalid(day === undefined && next.length >= 10);
    if (day === undefined) return;
    if (day) setCursor(day);
    // Keep the task version captured at the keystroke, even if a live update arrives.
    pending.current = {
      save: () => {
        if (day === latest.current) return;
        void onCommit(day).then((ok) => {
          if (!ok && !pending.current) {
            setText(inputDate(latest.current, lang));
            setCursor(latest.current ?? today);
          }
        });
      },
    };
    if (day) pending.current.timer = setTimeout(flush, 500);
  }

  function choose(day: string | null) {
    if (busy) return;
    cancel();
    close();
    void onCommit(day);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    let target: string | null;
    switch (event.key) {
      case 'ArrowRight':
        target = offsetDay(day, 1);
        break;
      case 'ArrowLeft':
        target = offsetDay(day, -1);
        break;
      case 'ArrowDown':
        target = offsetDay(day, 7);
        break;
      case 'ArrowUp':
        target = offsetDay(day, -7);
        break;
      case 'Home':
        target = offsetDay(day, -weekday(day));
        break;
      case 'End':
        target = offsetDay(day, 6 - weekday(day));
        break;
      case 'PageUp':
        target = offsetMonth(day, event.shiftKey ? -12 : -1);
        break;
      case 'PageDown':
        target = offsetMonth(day, event.shiftKey ? 12 : 1);
        break;
      default:
        return;
    }
    event.preventDefault();
    if (target && target !== cursor) {
      moveFocus.current = true;
      setCursor(target);
    }
  }

  return (
    <>
      <BoardActionHeader icon="calendar" title={t('Task due date')}>
        <span title={title}>{title}</span>
      </BoardActionHeader>
      <div className="actions-body">
        <div className="date-entry">
          <CardIcon name="calendar" size={16} />
          <input
            type="text"
            aria-label={t('Due date')}
            aria-invalid={invalid}
            value={text}
            readOnly={busy}
            placeholder={t('MM/DD/YYYY')}
            maxLength={10}
            autoComplete="off"
            onChange={(e) => typeDate(e.target.value)}
            onBlur={() => {
              if (parsed === undefined) setInvalid(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (parsed === undefined) {
                  setInvalid(true);
                  return;
                }
                flush();
                close();
              }
              if (e.key === 'Escape') cancel();
            }}
          />
          <DueBadge left={left} />
        </div>
        {invalid && (
          <p role="alert" className="error small">
            {t('Enter a valid date (MM/DD/YYYY).')}
          </p>
        )}
        <div className="shortcuts">
          {shortcuts.map(([day, name]) => (
            <button
              key={name}
              type="button"
              disabled={busy || !day}
              aria-pressed={day === selected}
              onClick={() => day && choose(day)}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="month-heading">
          {([-1, 1] as const).map((delta) => {
            const next = offsetMonth(cursor, delta);
            return (
              <button
                type="button"
                key={delta}
                className="quiet"
                aria-label={delta < 0 ? t('Previous month') : t('Next month')}
                disabled={!next}
                onClick={() => next && setCursor(next)}
              >
                <CardIcon name="next" size={16} />
              </button>
            );
          })}
          <strong aria-live="polite">{month}</strong>
        </div>
        <div className="date-grid" ref={grid} role="group" aria-label={month}>
          {t('Mon Tue Wed Thu Fri Sat Sun')
            .split(' ')
            .map((name) => (
              <span className="weekday" key={name} aria-hidden="true">
                {name}
              </span>
            ))}
          {days.map((day, index) => {
            if (!day) return <span key={index} />;
            const chosen = day === selected;
            return (
              <button
                type="button"
                key={day}
                className={
                  'quiet day' +
                  (day.slice(0, 7) !== cursor.slice(0, 7) ? ' outside' : '') +
                  (chosen && left !== null && left < 0 ? ' late' : '')
                }
                aria-current={day === today ? 'date' : undefined}
                aria-pressed={chosen}
                aria-label={fullDate.format(new Date(day))}
                tabIndex={day === cursor ? 0 : -1}
                onKeyDown={(e) => navigate(e, day)}
                disabled={busy}
                onClick={() => choose(day)}
              >
                {Number(day.slice(-2))}
              </button>
            );
          })}
        </div>
      </div>
      <div className="action-foot">
        <span className="legend">
          <span className="today-ring" />
          {t('Today, {day}', { day: dateLabel(today, { day: 'numeric', month: 'short' }) })}
        </span>
        {value && (
          <button
            type="button"
            className="quiet remove-date"
            disabled={busy}
            onClick={() => choose(null)}
          >
            <CardIcon name="close" />
            {t('Clear date')}
          </button>
        )}
      </div>
    </>
  );
}
