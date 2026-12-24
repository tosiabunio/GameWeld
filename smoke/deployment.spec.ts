import { expect, test } from '@playwright/test';
import history from '../changelog.json' with { type: 'json' };
import manifest from '../package.json' with { type: 'json' };
import { latestPullRequest } from './changelog.ts';

// CI checks out the same commit that supplied the image, including the version bump.
const version = `v${manifest.version}`;

test.use({ locale: 'en-US' });

test(`gameweld.eu shows ${version} and the latest PR in English and Polish`, async ({ page }) => {
  expect(history[0]?.version).toBe(manifest.version);
  const latest = latestPullRequest(history);
  const main = page.getByRole('main');
  const button = main.locator('button.app-version');
  const dialog = page.getByRole('dialog');
  const entries = dialog.locator('.changelog-body > ol > li');

  async function checkNotes(lang: 'en' | 'pl') {
    const heading = lang === 'en' ? 'Changelog' : 'Historia zmian';
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAccessibleName(heading);
    await expect(dialog).toHaveAttribute('lang', lang);
    await expect(entries.first().locator('.release-meta strong')).toHaveText(version);

    const entry = entries.nth(latest.index);
    await expect(entry.locator('.release-meta strong')).toHaveText(`v${latest.version}`);
    const link = entry
      .locator('.release-meta')
      .getByRole('link', { name: `PR #${latest.pr}`, exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute(
      'href',
      `https://github.com/tosiabunio/GameWeld/pull/${latest.pr}`,
    );
    const title = entry.locator(':scope > h3');
    const description = entry.locator(':scope > .rich-text');
    await expect(title).toBeVisible();
    await expect(title).toHaveText(latest[lang].title);
    await expect(description).toBeVisible();
    await expect(description).toHaveText(latest[lang].body, { useInnerText: true });
  }

  // Dokploy can still serve the previous build while the new container starts.
  // Navigate again on each attempt so an old document can never satisfy a new release.
  await expect(async () => {
    const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL('/');
    await expect(
      main.getByRole('heading', { level: 1, name: 'GameWeld', exact: true }),
    ).toBeVisible();
    await expect(button).toBeVisible();
    await expect(button).toBeInViewport();
    await expect(button).toHaveText(version, { useInnerText: true });

    // Login options only appear once the app has loaded its providers from the API.
    await expect(main.getByTestId(/^(persona-|sign-in-)/).first()).toBeVisible();

    await test.step(`Open PR #${latest.pr} in English from the version button`, async () => {
      await button.click({ timeout: 5_000 });
      await checkNotes('en');
    });
    await test.step(`Switch the open changelog to Polish and check PR #${latest.pr}`, async () => {
      await dialog.getByRole('button', { name: 'Polski', exact: true }).click({ timeout: 5_000 });
      await checkNotes('pl');
    });
  }).toPass({ timeout: 120_000, intervals: [3_000, 5_000, 10_000] });
});
