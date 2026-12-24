import { lang, LANGUAGES, setLang, t, type Lang } from '../i18n/index.ts';

export function LanguageSwitcher() {
  return (
    <nav className="language-switch" aria-label={t('Language')}>
      {(Object.keys(LANGUAGES) as Lang[]).map((code) =>
        code === lang ? (
          <span key={code} lang={code} aria-current="true">
            {LANGUAGES[code]}
          </span>
        ) : (
          <button
            key={code}
            type="button"
            className="link"
            lang={code}
            onClick={() => setLang(code)}
          >
            {LANGUAGES[code]}
          </button>
        ),
      )}
    </nav>
  );
}
