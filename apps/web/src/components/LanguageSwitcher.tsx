import { useContext } from 'react';
import { LANGUAGES, LocaleContext, type Lang } from '../i18n/index.ts';

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { lang, setLang, t, pending, error } = useContext(LocaleContext);
  const selected = pending ?? lang;
  return (
    <nav className="language-switch" aria-label={t('Language')} aria-busy={!!pending}>
      {(Object.keys(LANGUAGES) as Lang[]).map((code) => (
        <button
          key={code}
          type="button"
          className="link"
          lang={code}
          aria-label={compact ? LANGUAGES[code] : undefined}
          title={compact ? LANGUAGES[code] : undefined}
          aria-current={code === selected || undefined}
          aria-disabled={code === selected}
          tabIndex={code === selected ? -1 : 0}
          onClick={() => code !== selected && setLang(code)}
        >
          {compact ? code.toUpperCase() : LANGUAGES[code]}
        </button>
      ))}
      {error && (
        <span role="alert" className="error small">
          {error}
        </span>
      )}
    </nav>
  );
}
