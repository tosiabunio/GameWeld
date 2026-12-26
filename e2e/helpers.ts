import { expect, type Locator, type Page } from '@playwright/test';

/** Hold an asset request until the test has exercised the UI during loading. */
export function pauseDownload() {
  let resume!: () => void;
  const pending = new Promise<void>((resolve) => {
    resume = resolve;
  });
  return { pending, resume };
}

/**
 * The picker signs in through a background request, so every path into a session waits for the
 * signed-in shell before the test navigates. Going straight to a URL after the click races the
 * request that sets the session cookie and lands on the picker again.
 */
async function pickPersona(page: Page, persona: string) {
  await page.getByTestId(`persona-${persona}`).click();
  await expect(page.getByTestId('profile-trigger')).toBeVisible();
}

export async function signIn(page: Page, persona: string) {
  await page.goto('/');
  await pickPersona(page, persona);
}

export async function switchPersona(page: Page, persona: string) {
  await page.getByRole('button', { name: 'Switch persona' }).click();
  await pickPersona(page, persona);
}

export async function activateFromBacklog(page: Page, title: string) {
  await page
    .getByRole('navigation', { name: 'Project sections' })
    .getByRole('link', { name: 'Backlog' })
    .click();
  const card = page.getByTestId('item-card').filter({ hasText: title });
  await card.getByRole('button', { name: `Add ${title} to Workboard` }).click();
  await page
    .getByRole('dialog', { name: `Add ${title} to scope` })
    .getByRole('button', { name: 'Add to scope', exact: true })
    .click();
  await expect(card).toContainText('On ');
  await page.getByRole('link', { name: 'Workboard' }).click();
}

/**
 * A task opens in a modal window over the page it was opened from. That page stays in the
 * document underneath, inert, so what a test does to the task is looked up inside the window.
 */
export const taskModal = (page: Page) => page.getByTestId('task-modal');

/** A wide table scrolls on its own. The last column must remain reachable. */
export async function expectScrollableTable(table: Locator) {
  await expect(table).toBeVisible();
  const frame = table.locator('..');
  await expect(frame).toHaveCSS('overflow-x', 'auto');
  await expect(frame).toHaveAttribute('tabindex', '0');
  const last = table.locator('thead th').last();
  await frame.evaluate((el) => (el.scrollLeft = el.scrollWidth));
  expect(await frame.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  expect(await last.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(
    table.page().viewportSize()!.width,
  );
  expect(
    await table.page().evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
}

export async function closeTask(page: Page) {
  await taskModal(page).getByRole('button', { name: 'Close task' }).click();
  await expect(taskModal(page)).toHaveCount(0);
}

/** Links, Attachments, and Dependencies start closed while they are empty. */
export async function openResource(page: Page, title: 'Links' | 'Attachments' | 'Dependencies') {
  const panel = page.getByTestId(`resource-${title.toLowerCase()}`);
  if (!(await panel.evaluate((details: HTMLDetailsElement) => details.open))) {
    const summary = panel.locator('summary');
    // Let Playwright check stability after scrolling the side column into view.
    await summary.scrollIntoViewIfNeeded();
    await summary.click();
  }
  await expect(panel).toHaveJSProperty('open', true);
  await expect(panel.locator('.resource-content')).toBeVisible();
}

/** A 1×1 PNG, small enough to inline. */
export const TINY_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** Drops a file on a target the way a drag from the desktop does: a native drop with a DataTransfer. */
export async function dropFile(
  page: Page,
  target: Locator,
  file: { name: string; type: string; base64: string },
) {
  const dataTransfer = await page.evaluateHandle(({ name, type, base64 }) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], name, { type }));
    return dt;
  }, file);
  await target.dispatchEvent('dragenter', { dataTransfer });
  await target.dispatchEvent('dragover', { dataTransfer });
  await target.dispatchEvent('drop', { dataTransfer });
}

/**
 * A cover is the server's 800×450 rendition, filling its card's width in one 16:9 frame whatever
 * the original image's shape.
 */
export async function expectCoverFrame(card: Locator) {
  const cover = card.locator('img.cover');
  await expect(cover).toBeVisible();
  await expect(cover).toHaveAttribute('src', /\/attachments\/[0-9a-f-]+\/cover$/);
  await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(800);
  const [coverBox, cardBox] = [await cover.boundingBox(), await card.boundingBox()];
  expect(Math.abs(coverBox!.width - cardBox!.width)).toBeLessThanOrEqual(2);
  expect(coverBox!.width / coverBox!.height).toBeCloseTo(16 / 9, 1);
}

// A card moves optimistically. Wait for the write before the next gesture or reload.
export async function saveMove(page: Page, drop: () => Promise<void>) {
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/move'), {
      timeout: 5000,
    }),
    drop(),
  ]);
  expect(response.ok(), response.url()).toBe(true);
  await response.body();
}

// Follow dnd-kit's live announcements so the next key cannot outrun the previous step.
export async function moveByKeyboard(page: Page, ...keys: string[]) {
  const live = page.locator('[id^="DndLiveRegion"]');
  await page.keyboard.press('Space');
  await expect(live).toContainText('Picked up:');
  // The keyboard sensor attaches after pickup. Let the overlay paint and dnd-kit
  // measure its targets before sending the first arrow.
  const overlay = page.locator('.card.overlay');
  await expect(overlay).toBeVisible();
  await overlay.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  for (const key of keys) {
    if (key === 'Space') {
      await saveMove(page, () => page.keyboard.press(key));
    } else {
      const previous = await live.textContent();
      await page.keyboard.press(key);
      await expect(live).not.toHaveText(previous!);
      await expect(live).toContainText(key === 'Escape' ? 'Moving cancelled.' : 'is now at:');
    }
  }
}

export async function openLivePage(page: Page, path: string) {
  const [stream] = await Promise.all([page.waitForResponse('**/api/events'), page.goto(path)]);
  expect(stream.ok()).toBe(true);
  expect(stream.headers()['content-type']).toContain('text/event-stream');
}

/**
 * Creates the project's Workboard and waits for it. Creation is a request; moving on before it
 * answers finds no active board elsewhere, and the Backlog then offers no "Add to Workboard".
 */
export async function createWorkboard(page: Page, name: string) {
  await page
    .getByRole('form', { name: 'Create Workboard' })
    .getByLabel('Workboard name')
    .fill(name);
  await page.getByRole('button', { name: 'Create Workboard' }).click();
  await expect(page.getByTestId('workboard')).toBeVisible();
}
