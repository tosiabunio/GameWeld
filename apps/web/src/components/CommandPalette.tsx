import type { ProjectSummary, SearchResults } from '@gameweld/domain';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ComponentProps,
} from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { api } from '../api.ts';
import { LocaleContext, t } from '../i18n/index.ts';
import type { TaskLinkState } from '../taskLinks.ts';
import { initialsFor, projectColour } from './Brand.tsx';
import { CardIcon } from './CardIcon.tsx';

const groups = {
  task: 'Tasks',
  item: 'Backlog items',
  go: 'Go to',
  project: 'Projects',
};

type Entry = {
  key: string;
  group: keyof typeof groups;
  status?: 'Complete' | 'Accepted' | 'Ready for Review';
  label: string;
  hint?: string;
  to: string;
  state?: TaskLinkState;
} & ({ icon: ComponentProps<typeof CardIcon>['name'] } | { projectId: string });

function highlight(label: string, query: string) {
  if (!query) return label;
  const start = label.toLowerCase().indexOf(query.toLowerCase());
  if (start < 0) return label;
  const end = start + query.length;
  return (
    <>
      {label.slice(0, start)}
      <mark>{label.slice(start, end)}</mark>
      {label.slice(end)}
    </>
  );
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const SHORTCUT = isMac ? '⌘K' : 'Ctrl K';

/**
 * Quick open, on Cmd+K (Ctrl+K elsewhere) or its button in the top bar: a few letters find a
 * backlog item or a task of the open project, a section of it, or another project, and Enter
 * goes there. A task opens in its window over the page the viewer is on.
 */
export function CommandPalette() {
  const { lang } = useContext(LocaleContext);
  const { projectId } = useParams<{ projectId?: string }>();
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listbox = useRef<HTMLUListElement>(null);
  const [compact, setCompact] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [found, setFound] = useState<{ query: string; results: SearchResults | null } | null>(null);
  const term = query.trim();
  const results = found?.query === term ? found.results : undefined;
  const searching = Boolean(projectId && term && results === undefined);
  const [chosen, setChosen] = useState(0);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey)
        return;
      e.preventDefault();
      setOpen((was) => !was);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    const element = dialog.current!;
    element.showModal();
    setQuery('');
    setChosen(0);
    const phone = window.matchMedia('(max-width: 549px)');
    const resize = () => setCompact(phone.matches);
    resize();
    phone.addEventListener('change', resize);
    let current = true;
    void api.projects().then(
      (items) => current && setProjects(items),
      () => undefined,
    );
    return () => {
      current = false;
      phone.removeEventListener('change', resize);
      element.close();
    };
  }, [open]);

  // What was typed, looked up in the open project once the typing pauses.
  useEffect(() => {
    setFound(null);
    if (!open || !projectId || !term) return;
    let current = true;
    const timer = window.setTimeout(() => {
      void api.search(projectId, term).then(
        (results) => current && setFound({ query: term, results }),
        () => current && setFound({ query: term, results: null }),
      );
    }, 150);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [open, projectId, term]);

  const { entries, counts } = useMemo(() => {
    const q = term.toLowerCase();
    const matches = (label: string) => q === '' || label.toLowerCase().includes(q);
    const list: Entry[] = [];
    if (projectId) {
      const base = `/projects/${projectId}`;
      // A task opens over this page, unless this page is itself a task's.
      const over: TaskLinkState | undefined = pathname.startsWith(`${base}/tasks/`)
        ? undefined
        : { background: { pathname, search, hash } };
      for (const task of results?.tasks ?? [])
        list.push({
          key: `task:${task.id}`,
          group: 'task',
          icon: task.completed ? 'complete' : 'todo',
          label: task.title,
          hint: task.itemTitle,
          ...(task.completed ? { status: 'Complete' as const } : {}),
          to: `${base}/tasks/${task.id}`,
          ...(over ? { state: over } : {}),
        });
      for (const item of results?.items ?? [])
        list.push({
          key: `item:${item.id}`,
          group: 'item',
          icon: 'parent',
          label: item.title,
          ...(item.state === 'open'
            ? {}
            : {
                status:
                  item.state === 'done' ? ('Accepted' as const) : ('Ready for Review' as const),
              }),
          to: `${base}/breakdown/${item.id}`,
        });
      for (const [name, path, icon] of [
        ['Backlog', 'backlog', 'list'],
        ['Breakdown', 'breakdown', 'parent'],
        ['Workboard', 'board', 'board'],
        ['My tasks', 'my-tasks', 'checklist'],
        ['Project settings', 'settings', 'tune'],
      ] as const) {
        // Found by the name the viewer reads, which is the one in their language.
        const label = t(name);
        if (matches(label))
          list.push({ key: `go:${path}`, group: 'go', icon, label, to: `${base}/${path}` });
      }
    }
    for (const p of projects)
      if (p.id !== projectId && matches(p.name))
        list.push({
          key: `project:${p.id}`,
          group: 'project',
          projectId: p.id,
          label: p.name,
          to: `/projects/${p.id}`,
        });
    const counts = { task: 0, item: 0, go: 0, project: 0 };
    for (const entry of list) counts[entry.group]++;
    if (matches(t('All projects')))
      list.push({
        key: 'go:projects',
        group: 'project',
        icon: 'kinds',
        label: t('All projects'),
        to: '/',
      });
    return { entries: list, counts };
  }, [term, projectId, projects, results, pathname, search, hash, lang]);

  useLayoutEffect(() => {
    setChosen(0);
    if (listbox.current) listbox.current.scrollTop = 0;
  }, [entries]);

  function go(entry: Entry) {
    setOpen(false);
    void navigate(entry.to, entry.state ? { state: entry.state } : undefined);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (entries.length === 0) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const index = (chosen + step + entries.length) % entries.length;
      setChosen(index);
      listbox.current?.children[index]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const entry = entries[chosen];
      if (entry) go(entry);
    } else if (e.key === 'Escape') {
      // A search field would spend the first Escape on clearing its text.
      e.preventDefault();
      setOpen(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="quiet palette-button"
        onClick={() => setOpen(true)}
        aria-label={t('Quick open ({shortcut})', { shortcut: SHORTCUT })}
        title={t('Quick open ({shortcut})', { shortcut: SHORTCUT })}
      >
        <CardIcon name="search" />
        <span>{t('Search')}</span>
        <kbd>{SHORTCUT}</kbd>
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="palette"
          aria-label={t('Quick open')}
          onClose={() => setOpen(false)}
          onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div className="searchbar">
            <CardIcon name="search" size={20} />
            <input
              ref={input}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={
                !projectId
                  ? t('Find a project…')
                  : compact
                    ? t('Search GameWeld…')
                    : t('Search tasks, items, views and projects…')
              }
              aria-label={t('Quick open')}
              aria-controls="palette-results"
              aria-activedescendant={entries[chosen] ? 'palette-result-' + chosen : undefined}
              autoFocus
            />
            {query && (
              <button
                type="button"
                className="clear"
                onClick={() => {
                  setQuery('');
                  input.current?.focus();
                }}
              >
                {t('Clear')}
              </button>
            )}
            <button
              type="button"
              className="dismiss"
              aria-label={t('Close search')}
              onClick={() => setOpen(false)}
            >
              <CardIcon name="close" size={18} />
            </button>
          </div>
          <ul
            ref={listbox}
            id="palette-results"
            role="listbox"
            aria-label={t('Results')}
            aria-busy={searching}
          >
            {entries.map((entry, index) => (
              <li
                key={entry.key}
                role="presentation"
                className={'result-' + entry.group + (entry.to === '/' ? ' all-projects' : '')}
              >
                {entries[index - 1]?.group !== entry.group && (
                  <span className="palette-group">
                    <span>{t(groups[entry.group])}</span>
                    {counts[entry.group] > 0 && <span className="qty">{counts[entry.group]}</span>}
                  </span>
                )}
                <button
                  id={'palette-result-' + index}
                  type="button"
                  role="option"
                  aria-selected={index === chosen}
                  className={index === chosen ? 'chosen' : undefined}
                  onMouseMove={() => setChosen(index)}
                  onClick={() => go(entry)}
                  tabIndex={-1}
                >
                  {'icon' in entry ? (
                    <span className={entry.status === 'Complete' ? 'leading completed' : 'leading'}>
                      <CardIcon name={entry.icon} size={17} />
                    </span>
                  ) : (
                    <span
                      aria-hidden="true"
                      className="leading initials"
                      style={{ ['--tone' as string]: projectColour(entry.projectId) }}
                    >
                      {initialsFor(entry.label)}
                    </span>
                  )}
                  <span className="result-copy">
                    <span className="palette-label">{highlight(entry.label, term)}</span>
                    {entry.hint && <span className="palette-hint">{entry.hint}</span>}
                    {entry.status && (
                      <span
                        className={
                          'status ' + (entry.status === 'Ready for Review' ? 'waiting' : 'finished')
                        }
                      >
                        {t(entry.status)}
                      </span>
                    )}
                  </span>
                  {index === chosen && (
                    <span className="enter">
                      <CardIcon name="enter" size={16} />
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {entries.length === 0 && (
            <div role="status" className="palette-empty">
              <CardIcon name="search" size={24} />
              {searching ? (
                t('Searching…')
              ) : results === null ? (
                t('Could not search the project.')
              ) : (
                <>
                  <strong>{t('No results for “{query}”', { query: term })}</strong>
                  <span className="muted">{t('Check the spelling or try a shorter search.')}</span>
                </>
              )}
            </div>
          )}
          <div className="guide">
            {entries.length > 0 && (
              <>
                <span className="key">
                  <kbd>↑</kbd>
                  <kbd>↓</kbd>
                  <span>{t('Select')}</span>
                </span>
                <span className="key">
                  <kbd>Enter</kbd>
                  <span>{t('Open', undefined, 'action')}</span>
                </span>
              </>
            )}
            <span className="key">
              <kbd>Esc</kbd>
              <span>{t('Close')}</span>
            </span>
          </div>
        </dialog>
      )}
    </>
  );
}
