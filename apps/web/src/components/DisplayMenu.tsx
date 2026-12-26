import { useId } from 'react';
import { setDisplayOption, useDisplayOptions } from '../displayOptions.ts';
import { DONE_WINDOWS, type DoneWindow } from '../doneWindow.ts';
import { t } from '../i18n/index.ts';
import { ActionMenu } from './ActionMenu.tsx';
import { CardIcon } from './CardIcon.tsx';

const DONE_WINDOW_LABELS: Record<DoneWindow, string> = {
  30: '30 days',
  90: '90 days',
  0: 'All time',
};

type Diagram = 'collapse' | 'covers' | 'columns' | 'cards';

function LayoutDiagram({ kind }: { kind: Diagram }) {
  return (
    <span className="layout-diagram">
      <svg width="29" height="24" viewBox="0 0 29 24" fill="currentColor" aria-hidden="true">
        {kind === 'collapse' ? (
          <>
            <rect x="2" y="2" width="9" height="20" rx="1.6" opacity=".17" />
            <rect x="3.5" y="4" width="6" height="5" rx="1.6" />
            <rect x="3.5" y="11" width="6" height="4" rx="1.6" opacity=".65" />
            <rect x="13" y="2" width="2.7" height="20" rx="1.6" opacity=".8" />
            <rect x="18" y="2" width="9" height="20" rx="1.6" opacity=".17" />
            <rect x="19.5" y="4" width="6" height="8" rx="1.6" />
          </>
        ) : kind === 'covers' ? (
          <>
            <rect x="1" y="2" width="27" height="20" rx="1.6" opacity=".12" />
            <rect x="4" y="5" width="9" height="9" rx="1.6" opacity=".9" />
            <path d="m5 12 2.4-3 2 2L11 9l1 3z" fill="white" />
            <circle cx="10.5" cy="7.5" r="1.2" fill="white" />
            <rect x="15" y="6" width="10" height="2" rx="1" />
            <rect x="15" y="10" width="7" height="2" rx="1" opacity=".48" />
            <rect x="4" y="17" width="13" height="2" rx="1" opacity=".45" />
          </>
        ) : (
          <>
            <path d="M1 2h1.5v20H1zM26.5 2H28v20h-1.5z" opacity=".5" />
            <g transform={kind === 'cards' ? 'rotate(90 14.5 12)' : undefined}>
              <rect x="6" y="4" width="7.5" height="16" rx="1.6" opacity=".85" />
              <rect x="15.5" y="4" width="7.5" height="16" rx="1.6" opacity=".55" />
            </g>
          </>
        )}
      </svg>
    </span>
  );
}

function DisplayToggle({
  label,
  description,
  diagram,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  diagram: Diagram;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const hint = useId();
  return (
    <label className="menu-check">
      <LayoutDiagram kind={diagram} />
      <span className="display-copy">
        <strong>{label}</strong>
        <span id={hint}>{description}</span>
      </span>
      <input
        type="checkbox"
        checked={checked}
        aria-label={label}
        aria-describedby={hint}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

/** Only the Backlog has a Done lane. My tasks shows free-standing cards without lanes. */
export function DisplayMenu({ lanes = true, done = false }: { lanes?: boolean; done?: boolean }) {
  const options = useDisplayOptions();
  const period = useId();
  return (
    <ActionMenu
      label={t('Display options')}
      triggerClassName="quiet display-trigger"
      popoverClassName="options-popover display-popover"
      triggerContent={
        <>
          <CardIcon name="tune" size={16} />
          <span>{t('Display')}</span>
        </>
      }
    >
      <div className="options-head">
        <CardIcon name="tune" size={19} />
        <h2>{t('Display options')}</h2>
        <button type="button" className="quiet dismiss" aria-label={t('Close')} data-close-menu>
          <CardIcon name="close" size={18} />
        </button>
      </div>
      <div className="display-list">
        {lanes && (
          <DisplayToggle
            diagram="collapse"
            label={t('Collapse empty columns')}
            description={t('Keep just a narrow strip with the name.')}
            checked={options.collapseEmpty}
            onChange={(checked) => setDisplayOption('collapseEmpty', checked)}
          />
        )}
        <DisplayToggle
          diagram="covers"
          label={t('Small cover images')}
          description={t('Show a thumbnail beside the card title.')}
          checked={options.smallCovers}
          onChange={(checked) => setDisplayOption('smallCovers', checked)}
        />
        <DisplayToggle
          diagram={lanes ? 'columns' : 'cards'}
          label={lanes ? t('Center columns') : t('Center cards')}
          description={t('Split extra space evenly on both sides.')}
          checked={options.centered}
          onChange={(checked) => setDisplayOption('centered', checked)}
        />
      </div>
      {done && (
        <div
          className="done-period"
          role="radiogroup"
          aria-labelledby={period}
          aria-describedby={period + '-hint'}
        >
          <strong id={period}>
            <CardIcon name="calendar" size={15} />
            {t('Done column')}
          </strong>
          <span id={period + '-hint'}>{t('Date range for accepted items')}</span>
          <div className="periods">
            {DONE_WINDOWS.map((days) => (
              <label key={days}>
                <input
                  type="radio"
                  name={period}
                  value={days}
                  checked={options.doneWindow === days}
                  onChange={() => setDisplayOption('doneWindow', days)}
                />
                {t(DONE_WINDOW_LABELS[days])}
              </label>
            ))}
          </div>
        </div>
      )}
      <p className="menu-note">
        <CardIcon name="info" size={15} />
        {t('Settings are saved in this browser.')}
      </p>
    </ActionMenu>
  );
}
