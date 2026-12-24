import { readFileSync } from 'node:fs';
import { eld } from 'eld/medium';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { translateBatch } from './bergamot.mjs';

const markdown = unified().use(remarkParse).use(remarkGfm).use(remarkStringify, { bullet: '-' });
const detector = eld.newInstance();
detector.setLanguageSubset(['en', 'pl']);

// Keep Markdown structure, link targets, literal URLs and code out of the model.
function prose(node) {
  if (node.type === 'text') return [node];
  if (node.type === 'link' && node.children.length === 1) {
    const label = node.children[0].value;
    if (node.url === label || node.url === 'mailto:' + label || node.url === 'http://' + label)
      return [];
  }
  return node.children?.flatMap(prose) ?? [];
}

// Titles are plain text and can contain URLs or backticks as well. Numbers
// (especially versions) tend to be reformatted by the model.
const literal =
  /`[^`\n]+`|https?:\/\/\S+|\b(?:GameWeld|GitHub|GW\d+|main)\b|#\d+|\bv?\d+(?:[.,]\d+)*\b/gi;

function prepareLine(line, from) {
  const literals = new Map();
  const text = line.trim().replace(literal, (word) => {
    const token = 'GW' + (1001 + literals.size);
    literals.set(token, word);
    return token;
  });
  if (!/\p{L}/u.test(text.replace(/GW\d+/g, ''))) return { value: line };
  const part = {
    text: from === 'en' ? text.replace(/\bpull requests?\b/gi, 'PR') : text,
    value: line,
    accept(result) {
      if (!result?.trim()) return;
      // Discard a line if the model lost, duplicated or invented a token.
      const tokens = result.match(/GW\d+/g) ?? [];
      if (
        tokens.length !== literals.size ||
        new Set(tokens).size !== literals.size ||
        tokens.some((token) => !literals.has(token))
      )
        return;
      const translated = result.trim().replace(/GW\d+/g, (token) => literals.get(token));
      part.value = line.replace(line.trim(), () => translated);
    },
  };
  return part;
}

export async function translateChangelog(entries, translate = translateBatch) {
  const batches = { en: [], pl: [] };
  const output = entries.map(() => ({}));
  const fields = [];
  for (const [i, entry] of entries.entries()) {
    for (const key of ['title', 'body']) {
      if (!entry[key]) continue;
      const tree =
        key === 'body' ? markdown.parse(entry.body) : { type: 'text', value: entry.title };
      const nodes = prose(tree);
      const source = nodes
        .map((node) => node.value)
        .join(' ')
        .replace(literal, ' ');
      const from = detector.detect(source).language || 'en';
      const to = from === 'en' ? 'pl' : 'en';
      const lines = nodes.map((node) =>
        node.value.split('\n').map((line) => prepareLine(line, from)),
      );
      const pending = lines.flat().filter((line) => line.text);
      if (!pending.length) continue;
      batches[from].push(...pending);
      fields.push(() => {
        let changed = false;
        nodes.forEach((node, j) => {
          const value = lines[j].map((line) => line.value).join('\n');
          if (value !== node.value) changed = true;
          node.value = value;
        });
        if (!changed) return;
        const value = key === 'body' ? markdown.stringify(tree).trimEnd() : tree.value;
        if (value && value !== entry[key]) (output[i][to] ??= {})[key] = value;
      });
    }
  }
  for (const [from, batch] of Object.entries(batches)) {
    if (!batch.length) continue;
    const results = await translate(
      from,
      batch.map((part) => part.text),
    );
    batch.forEach((part, i) => part.accept(results[i]));
  }
  for (const finish of fields) finish();
  return output;
}

if (import.meta.main) {
  const entries = JSON.parse(readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(await translateChangelog(entries)));
}
