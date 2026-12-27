import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { translateChangelog } from './translate-changelog.mjs';
import { releaseNotes, versionMain as runVersion } from './version-main.mjs';

const versionMain = (cwd, sha, pulls = [], translate = () => []) =>
  runVersion(cwd, sha, () => pulls, translate);
const pull = (sha, pr, body = 'Updated the board.') => ({
  sha,
  pr,
  mergedAt: '2026-12-24T00:30:46Z',
  title: `Change ${pr}`,
  body,
});

test('publication extracts Markdown changes, ignores hidden notes and omits verification', () => {
  assert.equal(
    releaseNotes('Intro\r\n## Changes\r\n- **Fixed** a bug.\r\n\r\n## Verification\r\nTests'),
    '- **Fixed** a bug.',
  );
  assert.equal(releaseNotes('## Zmiany\n<!-- internal -->\nOpis.\n## Testy\nOK'), 'Opis.');
  assert.equal(
    releaseNotes('Ordinary description\n\n## Test plan\nRun CI'),
    'Ordinary description',
  );
  assert.equal(releaseNotes(null), '');
  assert.equal(releaseNotes('<!-- hidden -->'), '');
});

test('translation batches English and Polish independently for titles and notes', async () => {
  const entries = [
    { title: 'Open your projects', body: '- Nowe zadania są widoczne na tablicy.' },
    { title: 'Dodaj nowy projekt', body: '' },
    { title: 'GameWeld', body: '- Choose a project.' },
  ];
  const calls = [];
  const translated = await translateChangelog(entries, (from, texts) => {
    calls.push([from, texts]);
    return texts.map((text) => text.toUpperCase());
  });
  assert.deepEqual(calls, [
    ['en', ['Open your projects', 'Choose a project.']],
    ['pl', ['Nowe zadania są widoczne na tablicy.', 'Dodaj nowy projekt']],
  ]);
  assert.deepEqual(translated, [
    { pl: { title: 'OPEN YOUR PROJECTS' }, en: { body: '- NOWE ZADANIA SĄ WIDOCZNE NA TABLICY.' } },
    { en: { title: 'DODAJ NOWY PROJEKT' } },
    { pl: { body: '- CHOOSE A PROJECT.' } },
  ]);
});

test('translation preserves Markdown, code, literal URLs, brand names and version numbers', async () => {
  const body =
    '- See **changes** for [this release](https://gameweld.eu/path?q=15).\n- Run `npm ci` on main.\n- https://gameweld.eu/\n\n```js\nconst flag = true;\n```';
  const [result] = await translateChangelog(
    [{ title: 'Update GameWeld to v1.0.125 in #15 with `npm ci` at https://gameweld.eu/', body }],
    (from, texts) => {
      assert.equal(from, 'en');
      assert.doesNotMatch(texts.join(' '), /GameWeld|main|1\.0\.125|#15|npm ci|https:|flag/);
      return texts.map((text) => text.toUpperCase());
    },
  );
  assert.equal(
    result.pl.title,
    'UPDATE GameWeld TO v1.0.125 IN #15 WITH `npm ci` AT https://gameweld.eu/',
  );
  assert.match(
    result.pl.body,
    /- SEE \*\*CHANGES\*\* FOR \[THIS RELEASE\]\(https:\/\/gameweld\.eu\/path\?q=15\)/,
  );
  assert.ok(result.pl.body.includes('- RUN `npm ci` ON main.'));
  assert.ok(result.pl.body.includes('https://gameweld.eu/'));
  assert.ok(result.pl.body.includes('```js\nconst flag = true;\n```'));
});

test('a missing or duplicated version placeholder never changes a release number', async () => {
  const entry = { title: 'Update to 1.0.125', body: 'Use version 1.0.125.' };
  const result = await translateChangelog([entry], () => ['Aktualizacja', 'GW1001 GW1001']);
  assert.deepEqual(result, [{}]);
});

test('a whole sentence gives the model context across emphasis, links and UI labels', async () => {
  const entry = {
    body: '- Click **Show original** to see the [full *description*](https://example.com/a).\n- In your profile, choose **Automatic (browser language)**.',
  };
  const [result] = await translateChangelog([entry], (from, texts) => {
    assert.equal(from, 'en');
    assert.deepEqual(texts, [
      'Click GW1001 to see the <a>full <i>description</i></a>.',
      'In your profile, choose GW1001.',
    ]);
    return ['Kliknij GW1001, aby zobaczyć <a>pełny <i>opis</i></a>.', 'W profilu wybierz GW1001.'];
  });
  assert.equal(
    result.pl.body,
    '- Kliknij **Pokaż oryginał**, aby zobaczyć [pełny *opis*](https://example.com/a).\n- W profilu wybierz **Automatycznie (język przeglądarki)**.',
  );
});

test('release terminology distinguishes drafts from projects and keeps exact section names', async () => {
  const entry = {
    title: 'Save your drafts',
    body: '- Your drafts are safe, even when you change projects.\n- Move a card from the **Backlog** to the **Workboard**.\n- GameWeld follows changes to your browser settings.',
  };
  const [result] = await translateChangelog([entry], (from, texts) => {
    assert.equal(from, 'en');
    assert.deepEqual(texts, [
      'Save your <span>drafts</span>',
      'Your <span>drafts</span> are safe, even when you change projects.',
      'Move a card from the GW1001 to the GW1002.',
      'GW1001 responds to changes in your browser settings.',
    ]);
    return [
      'Zapisz swoje <span>przeciągi</span>',
      'Twoje <span>projekty</span> są bezpieczne, nawet gdy zmieniasz projekty.',
      'Przenieś kartę z GW1001 do GW1002.',
      'GW1001 reaguje na zmiany ustawień przeglądarki.',
    ];
  });
  assert.equal(result.pl.title, 'Zapisz swoje szkice');
  assert.equal(
    result.pl.body,
    '- Twoje szkice są bezpieczne, nawet gdy zmieniasz projekty.\n- Przenieś kartę z sekcji **Backlog** do sekcji **Tablica**.\n- GameWeld reaguje na zmiany ustawień przeglądarki.',
  );
});

test('Polish notes use natural English, including UI labels and both language names', async () => {
  const entry = {
    title: 'Otwórz Backlog',
    body: '- Wybierz „Pokaż oryginał” w historii zmian.\n- Zachowaj szkic.\n- Dodano możliwość czytania opisów po polsku i angielsku bez logowania.',
  };
  const [result] = await translateChangelog([entry], (from, texts) => {
    assert.equal(from, 'pl');
    assert.deepEqual(texts, [
      'Wybierz GW1001 w historii zmian.',
      'Zachowaj <span>szkic</span>.',
      'Dodano możliwość czytania opisów w języku polskim i angielskim bez logowania.',
    ]);
    return [
      'Select GW1001 in the history of changes.',
      'Keep the <span>sketch</span>.',
      'Added the ability to read descriptions in Polish and English without logging in.',
    ];
  });
  assert.equal(result.en.title, 'Open the Backlog');
  assert.equal(
    result.en.body,
    '- Select “Show original” in the changelog.\n- Keep the draft.\n- You can now read descriptions in Polish and English without signing in.',
  );
});

test('known labels translate in both directions without invoking the model', async () => {
  const result = await translateChangelog(
    [
      { title: 'Show original', body: '**Pokaż tłumaczenie**' },
      { title: 'Moje zadania', body: '**Save**' },
    ],
    () => assert.fail('Unexpected translation request'),
  );
  assert.deepEqual(result, [
    { pl: { title: 'Pokaż oryginał' }, en: { body: '**Show translation**' } },
    { en: { title: 'My tasks' }, pl: { body: '**Zapisz**' } },
  ]);
});

test('corrupt formatting or protected text leaves the whole affected field in the original language', async () => {
  for (const invalid of [
    'Otwórz <b>opis</b>.',
    'Otwórz <a>opis',
    'Otwórz <a>opis</a> GW1234.',
    '',
  ]) {
    const [result] = await translateChangelog(
      [
        {
          title: 'Read the changelog',
          body: 'Choose a language.\n\nRead [the full description](https://example.org).',
        },
      ],
      () => ['Przeczytaj historię zmian', 'Wybierz język.', invalid],
    );
    assert.deepEqual(result, { pl: { title: 'Przeczytaj historię zmian' } });
  }
});

test('terminology leaves inline code, HTML and links intact, even in tables with empty cells', async () => {
  const body =
    '| Task | Status |\n| --- | --- |\n| See `drafts` and [more](https://example.com/changelog) | |\n\n<span>Details</span>';
  const [result] = await translateChangelog([{ body }], (from, texts) => {
    assert.equal(from, 'en');
    assert.doesNotMatch(texts.join(' '), /drafts|https|<span>/);
    return texts.map((text) => text.toUpperCase());
  });
  assert.match(result.pl.body, /SEE `drafts` AND \[MORE\]\(https:\/\/example.com\/changelog\)/);
  assert.match(result.pl.body, /<span>DETAILS<\/span>/);
});

// Each push goes to a private, local bare repository. Only GitHub's PR metadata is simulated.
function fixture(t, version = '1.0.123') {
  const dir = mkdtempSync(join(tmpdir(), 'gameweld-version-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, 'work');
  const origin = join(dir, 'origin.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['init', '-q', '-b', 'main', cwd]);
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.org');
  git('config', 'commit.gpgsign', 'false');
  git('remote', 'add', 'origin', origin);
  const write = (file, value) =>
    writeFileSync(join(cwd, file), JSON.stringify(value, null, 2) + '\n');
  const read = (file) => JSON.parse(readFileSync(join(cwd, file), 'utf8'));
  write('package.json', { name: 'gameweld', version, license: 'MIT' });
  write('package-lock.json', { version, packages: { '': { version }, web: { version: '0.0.0' } } });
  write('changelog.json', [{ version, ...pull('previous', 13) }]);
  git('add', '.');
  git('commit', '-qm', 'Initial version');

  function merge(branch, edit = () => {}) {
    git('switch', '-qc', branch);
    edit();
    git('commit', '-qam', 'Work on the branch', '--allow-empty');
    git('switch', '-q', '-');
    git('merge', '--no-ff', '-qm', 'Merge branch', branch);
  }
  function push() {
    git('push', '-q', 'origin', 'main');
    return git('rev-parse', 'HEAD');
  }
  function check(sha, expected) {
    assert.equal(git('rev-parse', 'origin/main'), sha);
    assert.equal(read('package.json').version, expected);
    const lock = read('package-lock.json');
    assert.equal(lock.version, expected);
    assert.equal(lock.packages[''].version, expected);
    assert.equal(lock.packages.web.version, '0.0.0');
    assert.equal(read('changelog.json')[0].version, expected);
  }
  return { cwd, git, merge, push, check, read, write };
}

test('one patch per merge, starting at 1.0.124, even when the workflow is rerun', (t) => {
  const { cwd, git, merge, push, check, read } = fixture(t);
  merge('first');
  const first = push();
  const pr = pull(first, 14, 'A list\n\n- `one`\n- "two"');
  const published = versionMain(cwd, first, [pr]);
  check(published, '1.0.124');
  assert.equal(git('rev-parse', 'HEAD^'), first);
  assert.equal(
    git('diff', '--name-only', first, published),
    'changelog.json\npackage-lock.json\npackage.json',
  );
  assert.deepEqual(read('changelog.json')[0], { version: '1.0.124', ...pr });
  assert.equal(versionMain(cwd, published), published);
  git('switch', '-q', '--detach', first);
  assert.equal(versionMain(cwd, first, [pull(first, 14, 'Edited later')]), published);
  git('switch', '-q', 'main');
  merge('second');
  check(versionMain(cwd, push()), '1.0.125');
  const history = read('changelog.json');
  assert.equal(history.length, 3);
  assert.equal(history[0].pr, null);
  assert.equal(history[0].title, 'Merge branch');
  assert.deepEqual(history[1], { version: '1.0.124', ...pr });
});

test('a minor bump preserves the patch sequence and is consumed once across retries', (t) => {
  const { cwd, git, merge, push, check, read, write } = fixture(t, '1.0.167');
  write('package.json', { ...read('package.json'), bumpMinor: true });
  git('commit', '-qam', 'Request minor bump');
  const direct = push();
  assert.equal(versionMain(cwd, direct), direct);
  check(direct, '1.0.167');
  merge('first');
  const first = push();
  const pr = pull(first, 58);
  const published = versionMain(cwd, first, [pr]);
  check(published, '1.1.168');
  assert.ok(!('bumpMinor' in read('package.json')));
  assert.deepEqual(read('changelog.json')[0], { version: '1.1.168', ...pr });
  git('switch', '-q', '--detach', first);
  assert.equal(versionMain(cwd, first), published);
  git('switch', '-q', 'main');
  merge('second');
  check(versionMain(cwd, push()), '1.1.169');
  assert.deepEqual(
    read('changelog.json').map((entry) => entry.version),
    ['1.1.169', '1.1.168', '1.0.167'],
  );
});

test('a pending merge before a minor bump stays on the previous release line', (t) => {
  const { cwd, git, merge, push, check, read, write } = fixture(t, '1.0.166');
  merge('older');
  merge('newer', () => write('package.json', { ...read('package.json'), bumpMinor: true }));
  merge('latest');
  check(versionMain(cwd, push()), '1.1.169');
  assert.deepEqual(
    read('changelog.json').map((entry) => entry.version),
    ['1.1.169', '1.1.168', '1.0.167', '1.0.166'],
  );
});

test('direct pushes keep the version, a squash and a multi-commit rebase each count once', (t) => {
  const { cwd, git, push, check, write, read } = fixture(t);
  write('package.json', { ...read('package.json'), description: 'Unrelated edit' });
  git('commit', '-qam', 'Direct push');
  const direct = push();
  assert.equal(versionMain(cwd, direct), direct);
  check(direct, '1.0.123');
  git('commit', '-qm', 'Squashed PR', '--allow-empty');
  const squash = git('rev-parse', 'HEAD');
  git('commit', '-qm', 'Rebased commit 1', '--allow-empty');
  git('commit', '-qm', 'Rebased commit 2', '--allow-empty');
  const rebase = push();
  const pulls = [pull(squash, 14), pull(rebase, 15, '')];
  check(versionMain(cwd, rebase, pulls), '1.0.125');
  assert.deepEqual(read('changelog.json').slice(0, 2), [
    { version: '1.0.125', ...pulls[1] },
    { version: '1.0.124', ...pulls[0] },
  ]);
});

test('a newer push supersedes the old one and accounts for both pending merges', (t) => {
  const { cwd, git, merge, push, check } = fixture(t);
  merge('one');
  const older = push();
  merge('two');
  const newer = push();
  git('switch', '-q', '--detach', older);
  assert.equal(versionMain(cwd, older), null);
  assert.equal(git('status', '--porcelain'), '');
  git('switch', '-q', 'main');
  check(versionMain(cwd, newer), '1.0.125');
});

test('a PR which itself contains a merge still advances the patch only once', (t) => {
  const { cwd, git, merge, push, check } = fixture(t);
  git('switch', '-qc', 'feature');
  merge('nested');
  git('switch', '-q', 'main');
  git('merge', '--no-ff', '-qm', 'Merge feature', 'feature');
  check(versionMain(cwd, push()), '1.0.124');
});

test('inconsistent version fields stop publication', (t) => {
  const { cwd, git, merge, push, write, read } = fixture(t);
  write('package-lock.json', { ...read('package-lock.json'), version: '1.0.99' });
  git('commit', '-qam', 'Outdated lockfile');
  merge('feature');
  const sha = push();
  assert.throws(() => versionMain(cwd, sha), /matching major.minor.patch/);
  assert.equal(git('rev-parse', 'origin/main'), sha);
});

test('failed translation publishes originals and the next merge fills gaps exactly once', (t) => {
  const warning = t.mock.method(console, 'warn', () => {});
  const { cwd, git, merge, push, read, check } = fixture(t);
  merge('first');
  const first = push();
  const firstPull = pull(first, 14);
  const failed = versionMain(cwd, first, [firstPull], () => {
    throw new Error('model unavailable');
  });
  check(failed, '1.0.124');
  assert.equal(warning.mock.callCount(), 1);
  assert.deepEqual(read('changelog.json')[0], { version: '1.0.124', ...firstPull });
  const calls = [];
  function translate(items) {
    calls.push(items);
    return items.map(({ title }) => ({ pl: { title: 'PL ' + title } }));
  }
  git('switch', '-q', '--detach', first);
  assert.equal(versionMain(cwd, first, [], translate), failed);
  assert.equal(calls.length, 0);
  git('switch', '-q', 'main');
  merge('second');
  const second = push();
  const published = versionMain(cwd, second, [pull(second, 15)], translate);
  check(published, '1.0.125');
  assert.deepEqual(calls, [
    [15, 14, 13].map((pr) => ({ title: `Change ${pr}`, body: 'Updated the board.' })),
  ]);
  const history = read('changelog.json');
  assert.deepEqual(
    history.map((entry) => entry.translations.pl.title),
    ['PL Change 15', 'PL Change 14', 'PL Change 13'],
  );
  git('switch', '-q', '--detach', second);
  assert.equal(versionMain(cwd, second, [], translate), published);
  assert.equal(calls.length, 1);
  git('switch', '-q', 'main');
  merge('third');
  const third = push();
  check(versionMain(cwd, third, [pull(third, 16)], translate), '1.0.126');
  assert.deepEqual(calls[1], [{ title: 'Change 16', body: 'Updated the board.' }]);
  assert.deepEqual(read('changelog.json').slice(1), history);
});
