import { expect, test } from '@playwright/test';
import history from '../changelog.json' with { type: 'json' };
import { latestPullRequest } from './changelog.ts';
import { openSignIn, version } from './sign-in.ts';

test(`gameweld.eu shows ${version} and the latest PR in English and Polish`, async ({ page }) => {
  expect(`v${history[0]?.version}`).toBe(version);
  const latest = latestPullRequest(history);
  const dialog = page.getByRole('dialog');
  const entries = dialog.locator('.changelog-body > ol > li');

  async function checkNotes(lang: 'en' | 'pl') {
    const heading = lang === 'en' ? 'Changelog' : 'Historia zmian';
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAccessibleName(heading);
    await expect(dialog).toHaveAttribute('lang', lang);
    await expect(dialog.locator(`button[lang="${lang}"]`)).toHaveAttribute('aria-current', 'true');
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
    const button = await openSignIn(page);
    await test.step(`Open PR #${latest.pr} in English from the version button`, async () => {
      await button.click();
      await checkNotes('en');
    });
    await test.step(`Switch the open changelog to Polish and check PR #${latest.pr}`, async () => {
      const original = await dialog.evaluateHandle((element) => element);
      await dialog.getByRole('button', { name: 'Polski', exact: true }).click();
      await checkNotes('pl');
      await expect(
        original.evaluate((element) => element.isConnected && element.matches('dialog[open]')),
      ).resolves.toBe(true);
    });
  }).toPass({ timeout: 120_000, intervals: [3_000, 5_000, 10_000] });
});
