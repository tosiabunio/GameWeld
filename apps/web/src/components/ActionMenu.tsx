import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { notADrag } from '../dragSensors.ts';

function positionMenu(button: HTMLButtonElement, panel: HTMLDivElement, align: 'start' | 'end') {
  const rect = button.getBoundingClientRect();
  const left = align === 'start' ? rect.left : rect.right - panel.offsetWidth;
  const top = Math.min(rect.bottom + 6, innerHeight - panel.offsetHeight - 8);
  panel.style.left = `${Math.max(8, Math.min(left, innerWidth - panel.offsetWidth - 8))}px`;
  panel.style.top = `${Math.max(8, top)}px`;
}

/** Native popovers escape scrolling lanes and supply outside-click and Escape dismissal. */
export function ActionMenu({
  label,
  children,
  triggerContent,
  triggerClassName = 'action-trigger',
  popoverClassName,
  align = 'end',
  onOpen,
  onClose,
}: {
  label: string;
  children: ReactNode;
  /** What the trigger shows instead of the three dots, with the class that styles it. */
  triggerContent?: ReactNode;
  triggerClassName?: string;
  /** For a menu that holds more than a list of actions and needs its own width. */
  popoverClassName?: string;
  /** Which edge of the trigger the menu lines up with; a trigger on the left wants 'start'. */
  align?: 'start' | 'end';
  /** For a menu whose contents may have gone stale while it was shut. */
  onOpen?: () => void;
  /** Clear transient choices on native dismissal as well as a click on the trigger. */
  onClose?: () => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const panel = popover.current;
    const button = trigger.current;
    if (!open || !panel || !button) return;
    const anchor = button.getBoundingClientRect();
    // An inline editor can make an already open menu taller than the space below it.
    const observer = new ResizeObserver(() => positionMenu(button, panel, align));
    observer.observe(panel);
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && panel.contains(event.target)) return;
      if (event.type === 'scroll') {
        // Loading formatted text can adjust scrollTop without moving the trigger.
        // Scroll anchoring rounds to pixels, so allow a subpixel difference.
        const rect = button.getBoundingClientRect();
        if (Math.abs(rect.top - anchor.top) < 1 && Math.abs(rect.left - anchor.left) < 1) return;
      }
      panel.hidePopover();
    };
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [open, align]);

  function toggle() {
    const panel = popover.current;
    const button = trigger.current;
    if (!panel || !button) return;
    if (panel.matches(':popover-open')) {
      panel.hidePopover();
      setOpen(false);
      return;
    }
    panel.showPopover();
    onOpen?.();
    // `toggle` is queued by the browser; subscribe before an immediate scroll or resize.
    setOpen(true);
    positionMenu(button, panel, align);
    panel.querySelector<HTMLElement>(':is(button, select, input):enabled, a[href]')?.focus();
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={triggerClassName}
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        {...notADrag}
        onClick={toggle}
      >
        {triggerContent ?? (
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <circle cx="3" cy="8" r="1.3" fill="currentColor" />
            <circle cx="8" cy="8" r="1.3" fill="currentColor" />
            <circle cx="13" cy="8" r="1.3" fill="currentColor" />
          </svg>
        )}
      </button>
      <div
        id={id}
        ref={popover}
        popover="auto"
        className={`action-popover${popoverClassName ? ` ${popoverClassName}` : ''}`}
        role="group"
        aria-label={label}
        onToggle={(event) => {
          setOpen(event.newState === 'open');
          if (event.newState === 'closed') onClose?.();
        }}
        {...notADrag}
        onKeyDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('[data-close-menu]')) {
            popover.current?.hidePopover();
            trigger.current?.focus();
          }
        }}
      >
        {children}
      </div>
    </>
  );
}
