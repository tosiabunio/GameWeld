import {
  createContext,
  createElement,
  Fragment,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

/**
 * The interface's language. English is the source: every text in the code is English, and is
 * its own key. Another language is a dictionary from those texts to its own; a text it lacks
 * shows in English, so a new screen works before it is translated. The language is the
 * viewer's, kept in this browser, and defaults to its first supported language.
 */
export const LANGUAGES = { en: 'English', pl: 'Polski' } as const;
export type Lang = keyof typeof LANGUAGES;

const KEY = 'gameweld:lang';

function isLanguage(code: string | null): code is Lang {
  return code !== null && Object.hasOwn(LANGUAGES, code);
}

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (isLanguage(saved)) return saved;
  } catch {
    // Browser preferences still apply when storage is blocked.
  }

  const preferences = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const tag of preferences) {
    try {
      const code = new Intl.Locale(tag).language;
      if (isLanguage(code)) return code;
    } catch {
      // Skip a malformed tag and try the next preference.
    }
  }
  return 'en';
}

interface Locale {
  lang: Lang;
  t: typeof t;
  setLang: (next: Lang) => void;
  pending?: Lang;
  error?: string;
}

let locale: Locale = { lang: 'en', t, setLang };
let polish: { texts: Record<string, string>; plurals: Record<string, PluralForms> } | undefined;
const listeners = new Set<() => void>();

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

/**
 * Render the app again in place when the language changes. Plain helpers outside React
 * (including drag announcements) read the same snapshot. The changelog overrides the
 * context only for its own controls and content.
 */
export const LocaleContext = createContext<Locale>(locale);
export function useAppLocale() {
  return useSyncExternalStore(subscribe, () => locale);
}

function publish(next: Locale) {
  locale = next;
  document.documentElement.lang = next.lang;
  for (const notify of listeners) notify();
}

export function loadLanguage() {
  // Follow browser preferences on each visit until the viewer makes a choice.
  return setLang(initial(), false);
}

async function setLang(next: Lang, remember = true) {
  // Keep the current language until the dictionary is ready. A second choice
  // (even switching back to English) supersedes a slow download.
  if (next === 'pl' && !polish) {
    const loading = { lang: locale.lang, pending: next, t, setLang };
    publish(loading);
    try {
      polish = await import('./pl/index.ts');
    } catch {
      if (locale === loading)
        publish({ lang: locale.lang, t, setLang, error: 'Could not load Polish.' });
      return;
    }
    if (locale !== loading) return;
  }
  publish({ lang: next, t, setLang });
  if (!remember) return;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // The choice still works for the open page if storage is unavailable.
  }
}

export const formatDate = (date: string | Date, options?: Intl.DateTimeFormatOptions) =>
  (typeof date === 'string' ? new Date(date) : date).toLocaleDateString(locale.lang, options);
export const formatDateTime = (iso: string) => new Date(iso).toLocaleString(locale.lang);

const fill = (text: string, vars?: Record<string, string | number>) =>
  vars ? text.replace(/\{(\w+)\}/g, (whole, name: string) => String(vars[name] ?? whole)) : text;

/**
 * A text in the viewer's language. `{name}` in it is replaced from `vars`. One English word can
 * be two in another language ("Archive" the button, "Archive" the heading): `context` names the
 * use, and a dictionary may then carry "Archive [heading]" beside "Archive".
 */
export function t(text: string, vars?: Record<string, string | number>, context?: string): string {
  const dictionary = locale.lang === 'pl' && polish?.texts;
  if (!dictionary) return fill(text, vars);
  const own = context ? dictionary[`${text} [${context}]`] : undefined;
  return fill(own ?? dictionary[text] ?? text, vars);
}

/**
 * A text with elements inside it. The parts to wrap are numbered in the text,
 * "Next: <1>{title}</1>. See the <2>Backlog</2>.", and `wrap[n]` makes the element from what
 * stands between the tags, so a translation can put them where its own grammar wants them.
 */
export function tj(
  text: string,
  vars: Record<string, string | number> | undefined,
  wrap: Record<number, (inner: string) => ReactNode>,
): ReactNode {
  const parts = t(text, vars).split(/<(\d+)>(.*?)<\/\1>/s);
  // split() with two groups yields: text, number, inner, text, number, inner, …
  const nodes: ReactNode[] = [];
  for (let i = 0; i < parts.length; i += 3) {
    if (parts[i]) nodes.push(parts[i]);
    const n = parts[i + 1];
    if (n !== undefined) nodes.push(wrap[Number(n)]?.(parts[i + 2] ?? '') ?? parts[i + 2]);
  }
  return createElement(Fragment, null, ...nodes);
}

/** English has two forms of a noun, Polish three: one, a few (2–4, 22–24, …), and many. */
export type PluralForms = readonly [one: string, few: string, many: string];

const enPlural = (n: number, noun: string) =>
  n === 1
    ? noun
    : /(?:s|x|ch|sh)$/.test(noun)
      ? `${noun}es`
      : /[^aeiou]y$/.test(noun)
        ? `${noun.slice(0, -1)}ies`
        : `${noun}s`;

/**
 * The form of a noun that goes with a count: `${n} ${tp(n, 'task')}`. The English noun is the
 * key; its English plural is regular unless `plural` gives it.
 */
export function tp(n: number, noun: string, plural?: string): string {
  if (locale.lang === 'pl') {
    const forms = polish?.plurals[noun];
    if (forms) {
      if (n === 1) return forms[0];
      const tens = n % 100;
      return n % 10 >= 2 && n % 10 <= 4 && !(tens >= 12 && tens <= 14) ? forms[1] : forms[2];
    }
  }
  return n === 1 ? noun : (plural ?? enPlural(n, noun));
}
