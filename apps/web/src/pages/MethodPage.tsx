import { lazy, Suspense, useContext, useEffect, useState } from 'react';
import { BrandLink, SOURCE_URL } from '../components/Brand.tsx';
import { LanguageSwitcher } from '../components/LanguageSwitcher.tsx';
import { LocaleContext, t, type Lang } from '../i18n/index.ts';

const MethodArticle = lazy(() => import('../components/MethodArticle.tsx'));

// Each language is a chunk of its own, so nobody downloads the text they do not read.
const TEXTS: Record<Lang, () => Promise<{ default: string }>> = {
  en: () => import('../../../../docs/methodology.md?raw'),
  pl: () => import('../../../../docs/methodology.pl.md?raw'),
};
const TITLES: Record<Lang, string> = { en: 'The GameWeld Method', pl: 'Metoda GameWeld' };

/**
 * The GameWeld method, the way of working the product is built around. The text is
 * docs/methodology.md, and docs/methodology.pl.md in Polish, so the repository and the
 * application say the same. It is open to anyone, signed in or not, since it is written for
 * teams deciding whether to use GameWeld. It is in the viewer's language, which the page can
 * change as the profile does.
 */
export function MethodPage() {
  const { lang } = useContext(LocaleContext);
  const [article, setArticle] = useState<{ lang: Lang; text: string | null }>();

  useEffect(() => {
    let live = true;
    void TEXTS[lang]().then(
      (m) => live && setArticle({ lang, text: m.default }),
      () => live && setArticle({ lang, text: null }),
    );
    const before = document.title;
    document.title = TITLES[lang];
    return () => {
      live = false;
      document.title = before;
    };
  }, [lang]);

  return (
    <div className="method-page" id="top">
      <header className="method-head">
        <BrandLink />
        <LanguageSwitcher />
      </header>
      <main className="method" lang={lang}>
        {article?.lang !== lang ? (
          <p className="muted">{t('Loading…')}</p>
        ) : article.text === null ? (
          <p role="alert" className="error">
            {t('Could not load the method.')}
          </p>
        ) : (
          <Suspense fallback={<p className="muted">{t('Loading…')}</p>}>
            <MethodArticle key={lang} text={article.text} />
          </Suspense>
        )}
      </main>
      <footer className="method-foot">
        {t('GameWeld is open source.')}{' '}
        <a href={SOURCE_URL} target="_blank" rel="noreferrer">
          {t('Source code on GitHub')}
        </a>
      </footer>
    </div>
  );
}
