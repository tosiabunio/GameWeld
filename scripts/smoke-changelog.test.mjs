import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latestPullRequest } from '../smoke/changelog.ts';

const release = {
  version: '2.0.5',
  pr: 91,
  title: 'Etykiety',
  body: '- Wybierz **Edytuj**.\n- Zobacz [etykiety](/labels) w `Backlog`.',
  translations: {
    en: { title: 'Labels', body: 'Choose **Edit**.\n\nSee [labels](/labels) in `Backlog`.' },
  },
};

test('smoke compares the complete rendered notes and keeps inline punctuation', () => {
  const latest = latestPullRequest([release]);
  assert.deepEqual(latest.pl, {
    title: 'Etykiety',
    body: 'Wybierz Edytuj. Zobacz etykiety w Backlog.',
  });
  assert.deepEqual(latest.en, { title: 'Labels', body: 'Choose Edit. See labels in Backlog.' });
});

test('smoke selects the newest PR and handles English originals with Polish translations', () => {
  const newest = {
    version: '2.0.6',
    pr: 92,
    title: 'GameWeld',
    body: 'Open your project.',
    translations: { pl: { body: 'Otwórz swój projekt.' } },
  };
  const latest = latestPullRequest([{ ...newest, version: '2.0.7', pr: null }, newest, release]);
  assert.equal(latest.index, 1);
  assert.equal(latest.pr, 92);
  assert.equal(latest.version, '2.0.6');
  assert.equal(latest.en.body, newest.body);
  assert.deepEqual(latest.pl, { title: 'GameWeld', body: 'Otwórz swój projekt.' });
});

test('smoke rejects missing notes and never substitutes an older bilingual PR', () => {
  assert.throws(() => latestPullRequest([]), /No pull request/);
  assert.throws(
    () => latestPullRequest([{ ...release, pr: 92, body: '' }, release]),
    /Missing pl description for PR #92/,
  );
  for (const translations of [
    undefined,
    { en: { title: 'Labels' } },
    { en: { body: 'Wybierz Edytuj. Zobacz etykiety w Backlog.' } },
  ]) {
    assert.throws(
      () => latestPullRequest([{ ...release, pr: 92, translations }, release]),
      /distinct English and Polish descriptions for PR #92/,
    );
  }
});
