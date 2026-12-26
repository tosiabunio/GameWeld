import { useContext } from 'react';
import { LANGUAGES, LocaleContext, type Lang } from '../i18n/index.ts';

export function LanguageSwitcher({ compact = false }: { compact?: boolean | 'mobile' }) {
  const { lang, setLang, browser, t, pending, error } = useContext(LocaleContext);
  const selected = pending ?? lang;
  const choice = browser?.active ? 'auto' : selected;
  return (
    <nav className="language-switch" aria-label={t('Language')} aria-busy={!!pending}>
      {browser && (
        <button
          type="button"
          className="link"
          aria-label={t('Automatic (browser language)')}
          title={t('Automatic (browser language)')}
          aria-pressed={browser.active}
          aria-disabled={browser.active}
          tabIndex={browser.active ? -1 : 0}
          onClick={() => !browser.active && browser.select()}
        >
          Auto
        </button>
      )}
      {(Object.keys(LANGUAGES) as Lang[]).map((code) => (
        <button
          key={code}
          type="button"
          className="link"
          lang={code}
          aria-label={compact ? LANGUAGES[code] : undefined}
          title={compact ? LANGUAGES[code] : undefined}
          aria-current={code === selected || undefined}
          aria-disabled={code === choice}
          tabIndex={code === choice ? -1 : 0}
          onClick={() => code !== choice && setLang(code)}
        >
          {compact === 'mobile' ? (
            <>
              <span className="language-name">{LANGUAGES[code]}</span>
              <span className="language-code">{code.toUpperCase()}</span>
            </>
          ) : compact ? (
            code.toUpperCase()
          ) : (
            LANGUAGES[code]
          )}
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
