import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Components } from 'react-markdown';
import { t } from '../i18n/index.ts';
import { CardIcon } from './CardIcon.tsx';
import RichTextMarkdown from './RichTextMarkdown.tsx';

type Chapter = { id: string; number: string; title: string; line: number };

// Use the numbered headings in the published Markdown for both the links and their targets.
// Numeric anchors work in both languages and survive edits to the chapter titles.
function chaptersOf(text: string): Chapter[] {
  return text.split('\n').flatMap((line, i) => {
    const match = /^## (\d+)\. (.+)$/.exec(line);
    if (!match) return [];
    const number = match[1]!;
    return [{ id: 'section-' + number, number, title: match[2]!, line: i + 1 }];
  });
}

function Contents({ chapters }: { chapters: Chapter[] }) {
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const links = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (event.target instanceof Node && !nav.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [open]);

  useLayoutEffect(() => {
    const headings = chapters.map(({ id }) => document.getElementById(id));
    // The browser may have tried to follow the fragment before the article finished loading.
    headings.find((h) => h && '#' + h.id === window.location.hash)?.scrollIntoView();
    function update() {
      const threshold = (toggle.current?.offsetHeight ?? 0) + 70;
      let index = 0;
      for (const [i, heading] of headings.entries()) {
        if (heading && heading.getBoundingClientRect().top > threshold) break;
        index = i;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1) {
        index = headings.length - 1;
      }
      setActive(index);
    }
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [chapters]);

  useLayoutEffect(() => {
    const list = links.current;
    const link = list?.querySelector<HTMLElement>('[aria-current]');
    if (!list || !link || !list.clientHeight) return;
    // Keep the link visible in a short sidebar without scrolling the article.
    if (
      link.offsetTop < list.scrollTop ||
      link.offsetTop + link.offsetHeight > list.scrollTop + list.clientHeight
    ) {
      list.scrollTop = link.offsetTop - 48;
    }
  }, [active, open]);

  return (
    <nav
      ref={nav}
      className="method-contents"
      aria-label={t('Contents')}
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          setOpen(false);
          toggle.current?.focus();
        }
      }}
    >
      <div className="contents-title">
        <CardIcon name="list" size={18} />
        {t('Contents')}
        <span className="qty">{chapters.length}</span>
      </div>
      <button
        ref={toggle}
        type="button"
        className="contents-toggle"
        aria-expanded={open}
        aria-controls="method-links"
        onClick={() => setOpen(!open)}
      >
        <CardIcon name="list" size={18} />
        {t('Contents')}
        <span className="qty">
          {active + 1} / {chapters.length}
        </span>
        <CardIcon name="down" size={16} />
      </button>
      <div id="method-links">
        <div className="chapters" ref={links}>
          {chapters.map(({ id, number, title }, i) => (
            <a
              key={id}
              href={'#' + id}
              className="chapter"
              aria-current={active === i ? 'location' : undefined}
              onClick={() => setOpen(false)}
            >
              <span className="index">{number.padStart(2, '0')}</span>
              {title}
            </a>
          ))}
        </div>
        <a className="to-top" href="#top" onClick={() => setOpen(false)}>
          <CardIcon name="up" />
          {t('Back to top')}
        </a>
      </div>
    </nav>
  );
}

const articleComponents: Components = {
  h1: ({ children }) => (
    <h1>
      <span className="book-icon">
        <CardIcon name="book" size={23} />
      </span>
      {children}
    </h1>
  ),
  p: ({ node, children }) => {
    const first = node?.children[0];
    if (node?.children.length === 1 && first?.type === 'element' && first.tagName === 'strong') {
      return (
        <p className="takeaway">
          <CardIcon name="idea" size={19} />
          {children}
        </p>
      );
    }
    return <p>{children}</p>;
  },
  table: ({ node, children }) => {
    // When the three-column table stacks on a phone, repeat the original column labels.
    const head = node?.children.find((c) => c.type === 'element' && c.tagName === 'thead');
    const row =
      head?.type === 'element' &&
      head.children.find((c) => c.type === 'element' && c.tagName === 'tr');
    const labels =
      row && row.type === 'element'
        ? row.children.flatMap((cell) => {
            if (cell.type !== 'element' || cell.tagName !== 'th') return [];
            const value = cell.children[0];
            return value?.type === 'text' ? [value.value] : [];
          })
        : [];
    const style =
      labels.length === 3
        ? ({
            '--column-two': JSON.stringify(labels[1]),
            '--column-three': JSON.stringify(labels[2]),
          } as CSSProperties)
        : undefined;
    return <table style={style}>{children}</table>;
  },
};

export default function MethodArticle({ text }: { text: string }) {
  const chapters = useMemo(() => chaptersOf(text), [text]);
  return (
    <>
      {chapters.length > 0 && <Contents chapters={chapters} />}
      <RichTextMarkdown
        text={text}
        components={{
          ...articleComponents,
          h2: ({ node, children }) => {
            const chapter = chapters.find((c) => c.line === node?.position?.start.line);
            if (!chapter) return <h2>{children}</h2>;
            const { id, number, title } = chapter;
            return (
              <h2 id={id} tabIndex={-1} aria-label={number + '. ' + title}>
                <span className="serial">{number.padStart(2, '0')}</span>
                {title}
              </h2>
            );
          },
        }}
      />
    </>
  );
}
