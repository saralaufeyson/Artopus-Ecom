import { test, expect } from '@playwright/test';
import { fixtureUi } from './fixtures/ui.cjs';

for (const theme of ['light', 'dark']) {
  test(`admin sees recorded view totals and counts in both inventory layouts (${theme})`, async ({ page }) => {
    const requests = await fixtureUi(page, { role: 'admin', theme });
    await page.goto('/admin');
    const stats = page.getByRole('region', { name: 'Artwork Views', exact: true });
    await expect(stats).toBeVisible();
    for (const [label, value] of [['All time', '4'], ['Today (IST)', '1'], ['Past 7 days', '3'], ['Past 30 days', '4']]) {
      await expect(stats.locator('.metric-card').filter({ hasText: label }).locator('.metric-value')).toHaveText(value);
    }
    await expect(stats).toContainText('not unique visitors');
    await expect(page.getByText('4 views', { exact: true })).toBeVisible();
    await page.locator('.admin-nav').getByRole('button', { name: 'Products', exact: true }).click();
    await expect(page.getByRole('columnheader', { name: 'Views', exact: true })).toBeVisible();
    const rows = page.locator('.inventory-table tbody tr');
    await expect(rows.nth(0).locator('td').nth(5)).toHaveText('4');
    await expect(rows.nth(1).locator('td').nth(5)).toHaveText('0');
    await page.getByRole('button', { name: 'Grid', exact: true }).click();
    await expect(page.getByText('Views: 4', { exact: true })).toBeVisible();
    await expect(page.getByText('Views: 0', { exact: true })).toBeVisible();
    const size = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
    expect(size.scroll).toBeLessThanOrEqual(size.width);
    expect(requests.filter(({ method }: { method: string }) => method !== 'GET')).toEqual([]);
  });
}

test('empty view history displays zero rather than fabricated activity', async ({ page }) => {
  await fixtureUi(page, { role: 'admin' });
  await page.route('**/api/metrics', (route) => route.fulfill({ json: {
    products: 2, orders: 0, users: 1, productViews: [], topViewedProducts: [],
    artworkViewStats: { total: 0, today: 0, last7Days: 0, last30Days: 0 },
  } }));
  await page.goto('/admin');
  const stats = page.getByRole('region', { name: 'Artwork Views', exact: true });
  await expect(stats.locator('.metric-value')).toHaveText(['0', '0', '0', '0']);
  await expect(page.getByText('No artwork views recorded yet.')).toBeVisible();
  await page.locator('.admin-nav').getByRole('button', { name: 'Products', exact: true }).click();
  await expect(page.locator('.inventory-table tbody tr').first().locator('td').nth(5)).toHaveText('0');
});

test('unavailable metrics never turn into zero product views', async ({ page }) => {
  await fixtureUi(page, { role: 'admin' });
  await page.route('**/api/metrics', (route) => route.fulfill({ status: 503, json: { message: 'Isolated test failure' } }));
  await page.goto('/admin');
  await page.locator('.admin-nav').getByRole('button', { name: 'Products', exact: true }).click();
  await expect(page.getByText(/View counts are unavailable/)).toBeVisible();
  await expect(page.locator('.inventory-table tbody tr').first().locator('td').nth(5)).toHaveText('—');
  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  await expect(page.getByText('Views: —', { exact: true })).toHaveCount(2);
});

test('an older metrics response displays an explicit unavailable state', async ({ page }) => {
  await fixtureUi(page, { role: 'admin' });
  await page.route('**/api/metrics', (route) => route.fulfill({ json: { products: 2, orders: 0, users: 1 } }));
  await page.goto('/admin');
  const stats = page.getByRole('region', { name: 'Artwork Views', exact: true });
  await expect(stats.locator('.metric-value')).toHaveText(['—', '—', '—', '—']);
  await expect(stats.getByRole('status')).toHaveText('Artwork view statistics are unavailable.');
});
