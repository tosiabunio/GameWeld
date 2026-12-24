import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { lang, t } from '../i18n/index.ts';
import { LoadError } from './LoadError.tsx';

// Keep the growing history and the Markdown parser off the initial load.
async function loadChangelog() {
  const [history, renderer] = await Promise.all([
    import('../../../../changelog.json'),
    import('./RichTextMarkdown.tsx'),
  ]);
  return { entries: history.default, Markdown: renderer.default };
}

const pageSize = 10;
const date = new Intl.DateTimeFormat(lang, { dateStyle: 'long' });

export function ChangelogDialog({
  sourceUrl,
  onClose,
}: {
  sourceUrl: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [content, setContent] = useState<Awaited<ReturnType<typeof loadChangelog>> | null>();
  const [limit, setLimit] = useState(pageSize);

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
    <dialog
      ref={dialog}
      className="modal changelog"
      aria-labelledby="changelog-title"
      onCancel={close}
      onClick={(event) => event.target === event.currentTarget && close()}
    >
      <header className="modal-head">
        <h2 id="changelog-title">{t('Changelog')}</h2>
        <button type="button" className="quiet modal-close" aria-label={t('Close')} onClick={close}>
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
              {content.entries.slice(0, limit).map((entry) => (
                <li key={entry.version}>
                  <div className="release-meta">
                    <strong>v{entry.version}</strong>
                    <time dateTime={entry.mergedAt}>{date.format(new Date(entry.mergedAt))}</time>
                    {entry.pr && (
                      <a
                        href={`${sourceUrl}/pull/${entry.pr}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        PR #{entry.pr}
                      </a>
                    )}
                  </div>
                  <h3>{entry.title}</h3>
                  {entry.body && <content.Markdown text={entry.body} />}
                </li>
              ))}
            </ol>
            {limit < content.entries.length && (
              <button type="button" onClick={() => setLimit(limit + pageSize)}>
                {t('Show older versions')}
              </button>
            )}
          </>
        )}
      </div>
    </dialog>,
    document.body,
  );
}
