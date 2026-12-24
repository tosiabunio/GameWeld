import type { Nodes } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

type Language = 'en' | 'pl';
type Notes = { title: string; body: string };
type Release = Notes & {
  version: string;
  pr: number | null;
  translations?: Partial<Record<Language, Partial<Notes>>>;
};

const markdown = unified().use(remarkParse).use(remarkGfm);

// Compare the text a reader sees. Inline formatting keeps adjacent punctuation,
// while paragraphs, list items and table cells have whitespace between them.
function visibleText(node: Nodes, lang: Language): string {
  if ('value' in node) return node.value;
  if (node.type === 'break') return ' ';
  if (node.type === 'image' || node.type === 'imageReference')
    return node.alt || (lang === 'pl' ? 'obraz' : 'image');
  if (!('children' in node)) return '';
  const block = ['root', 'blockquote', 'list', 'listItem', 'table', 'tableRow'].includes(node.type);
  return node.children.map((child) => visibleText(child, lang)).join(block ? ' ' : '');
}

function notes(release: Release, lang: Language): Notes {
  const translation = release.translations?.[lang];
  const tree = markdown.parse(translation?.body ?? release.body);
  const body = visibleText(tree, lang).replace(/\s+/g, ' ').trim();
  if (!body) throw new Error(`Missing ${lang} description for PR #${release.pr}`);
  return { title: translation?.title ?? release.title, body };
}

export function latestPullRequest(history: Release[]) {
  // A merge outside GitHub can precede the latest PR. Never skip a PR with incomplete notes.
  const index = history.findIndex((entry) => entry.pr !== null);
  const release = history[index];
  if (!release?.pr) throw new Error('No pull request in the release history');
  const en = notes(release, 'en');
  const pl = notes(release, 'pl');
  if (en.body === pl.body)
    throw new Error(`Expected distinct English and Polish descriptions for PR #${release.pr}`);
  return { index, pr: release.pr, version: release.version, en, pl };
}
