import { texts } from '../apps/web/src/i18n/pl/index.ts';

// Use the labels users will actually see. Avoid reversing ambiguous labels or
// substituting interface templates that expect variables or React elements.
const labels = { en: new Map(), pl: new Map() };
for (const [en, pl] of Object.entries(texts)) {
  if (en.includes('{') || en.includes('[') || en.includes('<')) continue;
  labels.en.set(en, pl);
  labels.pl.set(pl, labels.pl.has(pl) ? null : en);
}
for (const name of ['Auto', 'EN', 'PL', 'Polski', 'English']) {
  labels.en.set(name, name);
  labels.pl.set(name, name);
}
for (const [en, pl] of [
  ['Draft', 'Szkic'],
  ['Drafts', 'Szkice'],
]) {
  labels.en.set(en, pl);
  labels.pl.set(pl, en);
}

export function labelFor(name, from) {
  return labels[from].get(name);
}

const sections = new Set(
  ['Backlog', 'Workboard', 'My tasks', 'Breakdown', 'Settings', 'Overview'].map(
    (key) => texts[key],
  ),
);

// Give ambiguous product vocabulary enough context for the model. Tag the
// noun "draft" so that we can correct its sense without changing a real
// project or sketch elsewhere in the same sentence.
export function prepareProse(text, from) {
  if (from === 'pl') {
    // The short form can otherwise give "English or English".
    return text
      .replace(/\bpo polsku (lub|i|albo) (?:po )?angielsku\b/g, 'w języku polskim $1 angielskim')
      .replace(/\bpo angielsku (lub|i|albo) (?:po )?polsku\b/g, 'w języku angielskim $1 polskim')
      .replace(/(?<!\p{L})szkic(?:u|em|owi|e|ów|om|ami|ach)?(?!\p{L})/giu, '<span>$&</span>');
  }
  return text
    .replace(/\bpull requests?\b/gi, 'PR')
    .replace(/\b[Cc]hangelog entries\b/g, (s) => matchCase(s, 'entries in the change history'))
    .replace(/\b[Cc]hangelog\b/g, (s) => matchCase(s, 'change history'))
    .replace(/\bfollows changes to\b/g, 'responds to changes in')
    .replace(
      /\byou keep (?:your )?unsaved (?:edits|changes)\b/g,
      'your unsaved changes are preserved',
    )
    .replace(/\bdrafts?\b/gi, '<span>$&</span>');
}

function matchCase(source, replacement) {
  return source[0] === source[0].toUpperCase()
    ? replacement[0].toUpperCase() + replacement.slice(1)
    : replacement;
}

function draftTerm(word, from) {
  if (from === 'pl') {
    return word.replace(/\bsketch(es)?\b/gi, (s, plural) =>
      matchCase(s, plural ? 'drafts' : 'draft'),
    );
  }
  // Polish inflects the noun for both case and number.
  return word.replace(
    /(?<!\p{L})(?:projekcie|(?:projekt|przeciąg)(y|i|u|em|owi|ów|om|ami|ach)?)(?!\p{L})/giu,
    (s, ending) => {
      if (s.toLowerCase() === 'projekcie') return matchCase(s, 'szkicu');
      const suffix = ending === 'y' || ending === 'i' ? 'e' : (ending ?? '');
      return matchCase(s, 'szkic' + suffix);
    },
  );
}

// Run before restoring literals. Never rewrite a command, URL or UI label.
export function refineProse(result, from, slots) {
  const text = result.replace(/<span>([^<>]*)<\/span>/gi, (_, word) => draftTerm(word, from));
  if (from === 'pl') {
    return text
      .replace(/\b(?:change history|history of changes?)\b/gi, (s) => matchCase(s, 'changelog'))
      .replace(/\blogin (screen|page)\b/g, 'sign-in $1')
      .replace(/\b([Ww]ithout|[Aa]fter|[Bb]efore) logging in\b/g, '$1 signing in')
      .replace(/\bsettings of the language\b/g, 'language settings')
      .replace(/\bWrite down (?=(?:the |your |a )?drafts?\b)/g, 'Save ')
      .replace(/^Added the ability to (?=[a-z])/, 'You can now ');
  }
  return (
    text
      // Inflect "sekcja" instead of changing an exact tab name such as "Moje zadania".
      .replace(/\b(z|w|do) (GW\d+)\b/gi, (s, prep, key) => {
        const label = slots.get(key)?.children?.[0]?.value;
        return label && sections.has(label) ? prep + ' sekcji ' + key : s;
      })
      .replace(/\bw górnym pasku/g, 'na górnym pasku')
      .replace(/\bna stronie Metoda\b/g, 'na stronie „Metoda”')
      .replace(/\bzapamiętywa\b/g, 'zapamiętuje')
      .replace(/\bbez ponownego ładowania strony\b/g, 'bez przeładowywania strony')
  );
}
