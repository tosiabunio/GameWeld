import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('the top bar switches the whole page in place and shares the profile preference', async ({
  page,
}) => {
  await signIn(page, 'director');
  const bar = page.getByRole('banner');
  const languages = bar.getByRole('navigation', { name: /^(Language|Język)$/ });
  const polish = languages.getByRole('button', { name: 'Polski' });
  const english = languages.getByRole('button', { name: 'English' });
  await expect(english).toHaveText('EN');
  await expect(english).toHaveAttribute('aria-current', 'true');
  await expect(polish).toHaveText('PL');
  await page.getByRole('link', { name: 'Demo project' }).click();
  const draft = page.getByTestId('lane-must').locator('.add-item').getByRole('textbox');
  await draft.fill('Keep this draft');
  const original = await draft.elementHandle();
  const url = page.url();

  await polish.press('Enter');
  await expect(languages).toHaveAccessibleName('Język');
  await expect(polish).toBeFocused();
  await expect(polish).toHaveAttribute('aria-current', 'true');
  await expect(english).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(bar.getByRole('link', { name: 'Podział' })).toBeVisible();
  await expect(page.getByTestId('lane-done').locator('h3')).toContainText('Gotowe');
  await expect(draft).toHaveAttribute('placeholder', 'Nowy element');
  await expect(draft).toHaveValue('Keep this draft');
  expect(await original.evaluate((el) => el.isConnected)).toBe(true);
  await expect(page).toHaveURL(url);

  // The changelog's independent choice must not affect the top bar or the profile.
  await bar.getByRole('button', { name: /Historia zmian/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: /^Auto/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'English' }).click();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(polish).toHaveAttribute('aria-current', 'true');
  await page.getByTestId('profile-trigger').click();
  const language = dialog.getByRole('navigation', { name: 'Język' });
  await expect(language.getByRole('button', { name: 'Polski' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await language.getByRole('button', { name: 'English' }).click();
  await dialog.getByRole('button', { name: 'Close profile' }).click();
  await expect(english).toHaveAttribute('aria-current', 'true');
  await expect(draft).toHaveValue('Keep this draft');
  await polish.click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  await page.reload();
  await expect(polish).toHaveAttribute('aria-current', 'true');
  await english.click();
  await expect(page.getByTestId('lane-done').locator('h3')).toContainText('Done');
});

test('restoring the browser language in the profile keeps the profile and draft open', async ({
  page,
}) => {
  await signIn(page, 'director');
  await page.getByRole('link', { name: 'Demo project' }).click();
  const draft = page.getByTestId('lane-must').locator('.add-item').getByRole('textbox');
  await draft.fill('Keep this draft');
  const original = await draft.elementHandle();
  const bar = page.getByRole('banner');
  await bar.getByRole('button', { name: 'Polski' }).click();
  await page.getByTestId('profile-trigger').click();
  const dialog = page.getByRole('dialog');
  const language = dialog.getByRole('navigation', { name: /Język|Language/ });
  await expect(language.getByRole('button', { name: 'Polski' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  const automatic = language.getByRole('button', { name: /^Auto/ });
  await automatic.click();
  await expect(automatic).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog).toHaveAccessibleName('Your profile');
  await dialog.getByRole('button', { name: 'Close profile' }).click();
  await expect(bar.getByRole('button', { name: /^Auto/ })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('gameweld:lang'))).toBeNull();
  await expect(draft).toHaveValue('Keep this draft');
  await expect(draft).toHaveAttribute('placeholder', 'New item');
  expect(await original.evaluate((el) => el.isConnected)).toBe(true);
});

test('the language controls fit beside the project and user controls on narrow screens', async ({
  page,
}) => {
  await signIn(page, 'director');
  await page.getByRole('link', { name: 'Demo project' }).click();
  await expect(page.getByTestId('backlog')).toBeVisible();
  const bar = page.getByRole('banner');
  for (const width of [1440, 1280, 1121, 1024, 820, 561, 390, 375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const fits = await bar.evaluate((el) => {
      const buttons = el.querySelectorAll(
        '.brand a, .app-version, .user > button, .language-switch button',
      );
      const brand = el.querySelector('.brand')!.getBoundingClientRect();
      const languages = el.querySelector('.language-switch')!.getBoundingClientRect();
      return (
        languages.top < brand.bottom &&
        el.scrollWidth <= window.innerWidth &&
        [...buttons].every((button) => {
          const { left, top, width, height, right } = button.getBoundingClientRect();
          return (
            left >= 0 &&
            right <= window.innerWidth &&
            button.contains(document.elementFromPoint(left + width / 2, top + height / 2))
          );
        })
      );
    });
    expect(fits, `top bar at ${width}px`).toBe(true);
  }
  await bar.getByRole('button', { name: 'Polski' }).click();
  await expect(bar.getByRole('link', { name: 'Ustawienia projektu' })).toBeInViewport({ ratio: 1 });
  await expect(bar.getByRole('button', { name: 'Zmień personę' })).toBeInViewport({ ratio: 1 });
  await bar.getByRole('button', { name: 'English' }).click();
  await bar.getByRole('button', { name: 'Switch persona' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in as' })).toBeVisible();
});
