import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LocaleContext, type Lang } from '../i18n/index.ts';
import { texts as polish } from '../i18n/pl/releaseLabels.ts';
import { CardIcon } from './CardIcon.tsx';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { LoadError } from './LoadError.tsx';
import type RichTextMarkdown from './RichTextMarkdown.tsx';

type ReleaseText = { title: string; body: string };
type Release = ReleaseText & {
  version: string;
  mergedAt: string;
  pr: number | null;
  translations?: Partial<Record<Lang, Partial<ReleaseText>>>;
};

// Keep the growing history and the Markdown parser off the initial load.
async function loadChangelog() {
  const [history, renderer] = await Promise.all([
    import('../../../../changelog.json'),
    import('./RichTextMarkdown.tsx'),
  ]);
  const entries: Release[] = history.default;
  return { entries, Markdown: renderer.default };
}

function ReleaseNotes({ entry, Markdown }: { entry: Release; Markdown: typeof RichTextMarkdown }) {
  const { lang, t } = useContext(LocaleContext);
  const [original, setOriginal] = useState(false);
  const translation = entry.translations?.[lang];
  const title = (!original && translation?.title) || entry.title;
  const body = (!original && translation?.body) || entry.body;
  return (
    <>
      <h3>{title}</h3>
      {body && <Markdown text={body} />}
      {(translation?.title || translation?.body) && (
        <button
          type="button"
          className="quiet release-language"
          onClick={() => setOriginal(!original)}
        >
          <CardIcon name="translate" />
          {original ? t('Show translation') : t('Show original')}
        </button>
      )}
    </>
  );
}

const pageSize = 10;

export function ChangelogDialog({
  sourceUrl,
  onClose,
}: {
  sourceUrl: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const header = useRef<HTMLElement>(null);
  const anchor = useRef<{ item: HTMLElement; offset: number } | null>(null);
  const { lang: pageLang } = useContext(LocaleContext);
  const [lang, setLang] = useState(pageLang);
  const date = useMemo(() => new Intl.DateTimeFormat(lang, { dateStyle: 'long' }), [lang]);
  const t = (text: string) => (lang === 'pl' ? (polish[text] ?? text) : text);
  const [content, setContent] = useState<Awaited<ReturnType<typeof loadChangelog>> | null>();
  const [limit, setLimit] = useState(pageSize);

  // Text and dates can wrap differently. Keep the release being read just
  // below the sticky header, even after loading several pages of older entries.
  function changeLanguage(next: Lang) {
    const element = dialog.current!;
    if (element.scrollTop > 0) {
      const edge = header.current!.getBoundingClientRect().bottom;
      for (const item of element.querySelectorAll<HTMLElement>('.changelog-body > ol > li')) {
        const { top, bottom } = item.getBoundingClientRect();
        if (bottom > edge) {
          anchor.current = { item, offset: top - edge };
          break;
        }
      }
    }
    setLang(next);
  }

  useLayoutEffect(() => {
    if (!anchor.current) return;
    const { item, offset } = anchor.current;
    const { top, height } = item.getBoundingClientRect();
    const edge = header.current!.getBoundingClientRect().bottom;
    // If the shorter translation would scroll out of sight, start at its heading.
    dialog.current!.scrollTop += top - edge - (height + offset > 0 ? offset : 0);
    anchor.current = null;
  }, [lang]);

  function load() {
    setContent(undefined);
    loadChangelog().then(setContent, () => setContent(null));
  }

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    document.documentElement.classList.add('modal-open');
    load();
    return () => {
      document.documentElement.classList.remove('modal-open');
      element.close();
    };
  }, []);

  function close() {
    dialog.current?.close();
    onClose();
  }

  return createPortal(
    <LocaleContext.Provider value={{ lang, t, setLang: changeLanguage }}>
      <dialog
        ref={dialog}
        lang={lang}
        className="modal changelog"
        aria-labelledby="changelog-title"
        onCancel={close}
        onClick={(event) => event.target === event.currentTarget && close()}
      >
        <header ref={header} className="modal-head">
          <h2 id="changelog-title">
            <span>
              <CardIcon name="reset" size={19} />
            </span>
            {t('Changelog')}
          </h2>
          <LanguageSwitcher compact="mobile" />
          <button
            type="button"
            className="quiet modal-close"
            aria-label={t('Close')}
            onClick={close}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path
                d="m3.5 3.5 9 9m0-9-9 9"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>
        <div className="changelog-body">
          {content === undefined ? (
            <p role="status">{t('Loading…')}</p>
          ) : content === null ? (
            <LoadError message={t('Could not load the changelog.')} retry={load} />
          ) : (
            <>
              <ol>
                {content.entries.slice(0, limit).map((entry, index) => (
                  <li key={entry.version}>
                    <div className="release-meta">
                      <strong>v{entry.version}</strong>
                      {index === 0 && <span className="release-latest">{t('Latest')}</span>}
                      <time dateTime={entry.mergedAt}>{date.format(new Date(entry.mergedAt))}</time>
                      {entry.pr && (
                        <a
                          href={`${sourceUrl}/pull/${entry.pr}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          PR #{entry.pr}
                          <CardIcon name="external" size={12} />
                        </a>
                      )}
                    </div>
                    <ReleaseNotes key={lang} entry={entry} Markdown={content.Markdown} />
                  </li>
                ))}
              </ol>
              {limit < content.entries.length && (
                <button type="button" onClick={() => setLimit(limit + pageSize)}>
                  <CardIcon name="down" />
                  {t('Show older versions')}
                </button>
              )}
            </>
          )}
        </div>
      </dialog>
    </LocaleContext.Provider>,
    document.body,
  );
}
