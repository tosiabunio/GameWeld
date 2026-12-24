import { useContext } from 'react';
import { LANGUAGES, LocaleContext, type Lang } from '../i18n/index.ts';

export function LanguageSwitcher() {
  const { lang, setLang, t } = useContext(LocaleContext);
  return (
    <nav className="language-switch" aria-label={t('Language')}>
      {(Object.keys(LANGUAGES) as Lang[]).map((code) => (
        <button
          key={code}
          type="button"
          className="link"
          lang={code}
          aria-current={code === lang || undefined}
          aria-disabled={code === lang}
          tabIndex={code === lang ? -1 : 0}
          onClick={() => code !== lang && setLang(code)}
        >
          {LANGUAGES[code]}
        </button>
      ))}
    </nav>
  );
}
