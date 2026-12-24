import { readFileSync } from 'node:fs';
import { eld } from 'eld/medium';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { labelFor, prepareProse, refineProse } from './changelog-terminology.mjs';
import { translateBatch } from './bergamot.mjs';

const markdown = unified().use(remarkParse).use(remarkGfm).use(remarkStringify, { bullet: '-' });
const detector = eld.newInstance();
detector.setLanguageSubset(['en', 'pl']);

function blocks(node) {
  if (['paragraph', 'heading', 'tableCell'].includes(node.type)) return [node];
  return node.children?.flatMap(blocks) ?? [];
}

function autolink(node) {
  if (node.type !== 'link' || node.children.length !== 1) return false;
  const label = node.children[0].value;
  return node.url === label || node.url === 'mailto:' + label || node.url === 'http://' + label;
}

function prose(node) {
  if (node.type === 'text') return node.value;
  if (autolink(node)) return '';
  return node.children?.map(prose).join(' ') ?? '';
}

const literal =
  /`[^`\n]+`|https?:\/\/\S+|\b(?:GameWeld|GitHub|GW\d+|main)\b|#\d+|\bv?\d+(?:[.,]\d+)*\b|[<>&]/gi;
const tags = { strong: 'b', emphasis: 'i', delete: 's', link: 'a', linkReference: 'a' };

// Translate one paragraph, heading or table cell at a time. The only markup
// seen by Bergamot is generated here. URLs, code and other opaque nodes are
// kept locally. Never parse translated text as HTML or Markdown.
function prepare(block, from) {
  const slots = new Map();
  const formatting = [];
  function keep(value) {
    const key = 'GW' + (1001 + slots.size);
    slots.set(key, value);
    return key;
  }
  function encode(node) {
    if (node.type === 'text') {
      const protectedText = node.value.replace(literal, keep);
      const quoted = protectedText.replace(/["“„]([^"“”„\n]+)["”]/g, (original, name) => {
        const label = labelFor(name, from);
        if (!label) return original;
        return keep(from === 'en' ? '„' + label + '”' : '“' + label + '”');
      });
      return prepareProse(quoted, from);
    }
    const tag = tags[node.type];
    if (!tag || autolink(node)) return keep(node);
    const [only] = node.children;
    if (node.children.length === 1 && only.type === 'text') {
      const label = labelFor(only.value, from);
      if (label) return keep({ ...node, children: [{ type: 'text', value: label }] });
    }
    formatting.push({ tag: '<' + tag + '>', node });
    const content = node.children.map(encode).join('');
    formatting.push({ tag: '</' + tag + '>' });
    return '<' + tag + '>' + content + '</' + tag + '>';
  }

  const [first] = block.children;
  const label = block.children.length === 1 && first.type === 'text' && labelFor(first.value, from);
  const text = label ? keep(label) : block.children.map(encode).join('');
  const pending = /\p{L}/u.test(text.replace(/GW\d+|<[^>]+>/g, ''));
  return {
    text: pending ? text : null,
    accept(result) {
      if (!text.trim()) return true; // An empty table cell has no translation.
      if (!pending) result = text;
      if (!result?.trim()) return false;
      const translated = refineProse(result, from, slots);
      const children = [];
      const stack = [children];
      let index = 0;
      for (const part of translated.split(/(<[^>]*>|GW\d+)/gi)) {
        if (!part) continue;
        const current = stack.at(-1);
        if (part.startsWith('<')) {
          const marker = formatting[index++];
          if (part.toLowerCase() !== marker?.tag) return false;
          if (marker.node) {
            const node = { ...marker.node, children: [] };
            current.push(node);
            stack.push(node.children);
          } else stack.pop();
        } else if (/^GW\d+$/i.test(part)) {
          // A lost, duplicated or invented placeholder invalidates this field.
          if (!slots.has(part)) return false;
          const original = slots.get(part);
          slots.delete(part);
          current.push(typeof original === 'string' ? { type: 'text', value: original } : original);
        } else {
          current.push({ type: 'text', value: part });
        }
      }
      if (slots.size || index !== formatting.length) return false;
      block.children = children;
      return true;
    },
  };
}

export async function translateChangelog(entries, translate = translateBatch) {
  const batches = { en: [], pl: [] };
  const output = entries.map(() => ({}));
  const fields = [];
  for (const [i, entry] of entries.entries()) {
    for (const key of ['title', 'body']) {
      if (!entry[key]) continue;
      const tree =
        key === 'body'
          ? markdown.parse(entry.body)
          : { type: 'heading', children: [{ type: 'text', value: entry.title }] };
      const units = blocks(tree);
      const original = units.map(prose).join(' ');
      // Shared names such as Backlog can outweigh a short Polish verb.
      const source = original.replace(literal, ' ').replace(/\b(?:Backlog|EN|PL|Auto)\b/g, ' ');
      if (!/\p{L}/u.test(source)) continue;
      const from = labelFor(original, 'pl') ? 'pl' : detector.detect(source).language || 'en';
      const to = from === 'en' ? 'pl' : 'en';
      const parts = units.map((block) => prepare(block, from));
      for (const part of parts) if (part.text) batches[from].push(part);
      fields.push(() => {
        // A field with broken markup falls back to the original as a whole.
        if (!parts.every((part) => part.accept(part.result))) return;
        if (units.map(prose).join(' ') === original) return;
        const value =
          key === 'body'
            ? markdown.stringify(tree).trimEnd()
            : tree.children.map((node) => node.value).join('');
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
    batch.forEach((part, i) => {
      part.result = results[i];
    });
  }
  for (const finish of fields) finish();
  return output;
}

if (import.meta.main) {
  const entries = JSON.parse(readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(await translateChangelog(entries)));
}
