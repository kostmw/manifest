import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { drawFakeCard } from './fakeCard';

/**
 * Accessibility: axe-core's WCAG 2.2 A and AA checks on every tab and sheet,
 * with a card in the batch so the Batch and Export views have content.
 */

test.describe.configure({ timeout: 90_000 });
test.use({ reducedMotion: 'reduce' });

const nav = (page: Page) => page.getByRole('navigation', { name: 'Sections' });

async function violations(page: Page) {
  // Sheets spring up and badges bounce: axe would judge colours halfway through a fade.
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return result.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    nodes: violation.nodes.map((node) => `${node.target.join(' ')}: ${node.failureSummary?.split('\n').slice(1).join(' ')}`).slice(0, 5),
  }));
}

test.beforeEach(async ({ page }) => {
  await page.route('https://cards.scryfall.io/**', (route) => route.abort());
  await page.route('https://assets.tcgdex.net/**', (route) => route.abort());
  await page.goto('./');
});

test('the Search tab, then the Batch tab and its sheets with a card in it', async ({ page }) => {
  await nav(page).getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Card name' })).toBeEnabled();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('combobox', { name: 'Card name' }).fill('sol ring');
  await page.getByRole('option', { name: 'Sol Ring', exact: true }).click();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Add CMM 410 Nonfoil', exact: true }).click();
  await expect(page.getByText(/^Added /)).toBeVisible();
  await nav(page).getByRole('button', { name: /^Batch/ }).click();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Export list' }).click();
  await expect(page.getByRole('dialog', { name: /^Export/ })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Batch options' }).click();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'New batch' }).click();
  await expect(page.getByRole('dialog', { name: 'New batch' })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('the Scan tab and its sheets', async ({ page }) => {
  await nav(page).getByRole('button', { name: 'Scan', exact: true }).click();
  await expect(page.getByLabel('Scan a photo')).toBeEnabled({ timeout: 60_000 });
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Scanner settings' }).click();
  await page.getByText('Debugging', { exact: true }).click();
  expect(await violations(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.getByRole('button', { name: /^Batch settings:/ }).click();
  expect(await violations(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('button', { name: 'Stop camera' })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('the Review tab, empty', async ({ page }) => {
  await nav(page).getByRole('button', { name: /^Review/ }).click();
  expect(await violations(page)).toEqual([]);
});

test('a scan result, then the Review tab with a card waiting, as a list and one by one', async ({ page }) => {
  await nav(page).getByRole('button', { name: 'Scan', exact: true }).click();
  await expect(page.getByLabel('Scan a photo')).toBeEnabled({ timeout: 60_000 });
  const dataUrl = await page.evaluate(drawFakeCard, { title: 'Lightning Bolt' });
  await page.getByLabel('Scan a photo').setInputFiles({ name: 'card.png', mimeType: 'image/png', buffer: Buffer.from(dataUrl.split(',')[1]!, 'base64') });
  const result = page.getByRole('region', { name: 'Scan result' });
  await expect(result).toBeVisible({ timeout: 30_000 });
  expect(await violations(page)).toEqual([]);
  await result.getByRole('button', { name: 'Later: keep it in Review' }).click();
  await nav(page).getByRole('button', { name: 'Review, 1' }).click();
  expect(await violations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Check them one by one' }).click();
  await expect(page.getByRole('region', { name: 'Card to review' })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});
