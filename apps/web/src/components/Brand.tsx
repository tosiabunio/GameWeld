import { useState } from 'react';
import { Link } from 'react-router';
import { t } from '../i18n/index.ts';
import { ChangelogDialog } from './ChangelogDialog.tsx';

/** Where GameWeld's source lives: it is open source (MIT). */
export const SOURCE_URL = 'https://github.com/tosiabunio/GameWeld';

declare const __APP_VERSION__: string;

export function AppVersion({ live = false }: { live?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="app-version"
        title={t('Changelog')}
        aria-label={`v${__APP_VERSION__} – ${t('Changelog')}`}
        aria-describedby={live ? 'live-status' : undefined}
        aria-haspopup="dialog"
        onClick={(event) => {
          // WebKit can leave a clicked button unfocused. Give the dialog a return target.
          event.currentTarget.focus({ preventScroll: true });
          setOpen(true);
        }}
      >
        v{__APP_VERSION__}
        <svg
          width="13"
          height="13"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M2 2.5V6h3.5M2.3 6a6 6 0 1 1 0 4M8 4.5V8l2 1.5" />
        </svg>
      </button>
      {open && <ChangelogDialog sourceUrl={SOURCE_URL} onClose={() => setOpen(false)} />}
    </>
  );
}

export function BrandLink({ live = false }: { live?: boolean }) {
  return (
    <div className="brand-home">
      <Link to="/" className="brand-link">
        <Logo size={28} />
        GameWeld
      </Link>
      <AppVersion live={live} />
    </div>
  );
}

/** Decorative marks: the accessible names live on the surrounding link, heading, or label. */
export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg
      className="logo"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="32" height="32" rx="9" fill="var(--accent-solid)" />
      {/* Two plates and the seam that joins them. */}
      <rect x="7" y="9" width="8" height="14" rx="2.5" fill="#fff" opacity="0.95" />
      <rect x="17" y="9" width="8" height="14" rx="2.5" fill="#fff" opacity="0.6" />
      <path
        d="M16 6.5v19"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="0.1 4"
      />
    </svg>
  );
}

/**
 * Distinct colours that all keep white initials at 4.5:1 or better. A continuous hue let similar
 * names land on near-identical colours, which hid people who share initials.
 */
const AVATAR_COLOURS = [
  '#4f46e5',
  '#7c3aed',
  '#c026d3',
  '#db2777',
  '#dc2626',
  '#c2410c',
  '#b45309',
  '#15803d',
  '#0f766e',
  '#0e7490',
  '#1d4ed8',
  '#475569',
];

export function initialsFor(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '')
    .join('')
    .toUpperCase();
}

/** FNV-1a spreads similar names apart and keeps the colour independent of list order. */
export function colourFor(key: string, palette: readonly string[]) {
  let hash = 0x811c9dc5;
  for (const ch of key) hash = Math.imul(hash ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return palette[hash % palette.length];
}

const PROJECT_COLOURS = [
  'var(--accent)',
  'var(--content)',
  'var(--code)',
  'var(--assets)',
  'var(--muted)',
];

export function projectColour(id: string) {
  return colourFor(id, PROJECT_COLOURS);
}

/**
 * The person's picture when they have one, otherwise initials on a colour derived from the name,
 * so a person looks the same everywhere. A picture that fails to load falls back to initials.
 */
export function Avatar({
  name,
  size = 28,
  url = null,
}: {
  name: string;
  size?: number;
  url?: string | null;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const picture = url && failed !== url ? url : null;
  return (
    <span
      aria-hidden="true"
      className={picture ? 'avatar picture' : 'avatar'}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.4,
        ['--avatar' as string]: colourFor(name, AVATAR_COLOURS),
      }}
    >
      {picture ? (
        <img src={picture} alt="" onError={() => setFailed(picture)} />
      ) : (
        initialsFor(name)
      )}
    </span>
  );
}

/** Stands in for an avatar where nobody is assigned. */
export function NobodyAvatar({ size = 28 }: { size?: number }) {
  return (
    <span
      className="avatar nobody"
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: size * 0.5 }}
    >
      ?
    </span>
  );
}
