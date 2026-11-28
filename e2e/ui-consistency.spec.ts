import { test, expect, type Page } from '@playwright/test';
import { fixtureUi } from './fixtures/ui.cjs';

const writes = (requests: Array<{ method: string; path: string }>) => requests.filter(({ method, path }) => method !== 'GET' && !['/api/page-views', '/api/payments/quote'].includes(path));
async function visit(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('main :is(h1, h2, h3):visible').first()).toBeVisible();
  await expect(page.locator('.store-header')).toHaveCount(1);
  await expect(page.locator('footer')).toHaveClass('app-footer');
}
async function fits(page: Page, label: string) {
  const result = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
    overflow: [...document.querySelectorAll('main *')].filter((el) => {
      const r = el.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && getComputedStyle(el).position !== 'fixed' && !el.closest('.inventory-table-container, .overflow-x-auto, [hidden]');
    }).slice(0, 4).map((el) => ({ tag: el.tagName, class: el.className })) }));
  expect(result.scrollWidth, `${label}: ${JSON.stringify(result)}`).toBeLessThanOrEqual(result.width);
}

test('public pages and policy subpages share the visual system and retain their destinations', async ({ page }) => {
  const requests = await fixtureUi(page, { filledCart: false });
  const errors: string[] = []; page.on('pageerror', (error) => errors.push(error.message));
  for (const path of ['/', '/shop', '/product/art', '/artist/artist', '/about-us', '/contact-us', '/login', '/register', '/verify-email?email=buyer%40test.invalid', '/cart', '/terms-and-conditions', '/privacy-policy', '/return-refund-cancellation-policy', '/shipping-policy', '/join-as-artist', '/artist-activate', '/missing-page']) {
    await visit(page, path); await fits(page, path);
    await expect(page.locator('.app-shell')).toHaveAttribute('data-audience', 'buyer');
    await expect(page.locator('.app-shell')).toHaveCSS('background-color', 'rgb(247, 243, 236)');
  }
  expect(errors).toEqual([]); expect(writes(requests)).toEqual([]);
});

test('account tabs, cart, checkout, return items and order status remain usable', async ({ page }) => {
  const requests = await fixtureUi(page, { role: 'customer' });
  await visit(page, '/profile');
  for (const [button, heading] of [['My wishlist','My wishlist'], ['My orders','My orders'], ['My address book','My address book'], ['My details','My details']]) {
    await page.getByRole('button', { name: button, exact: true }).click(); await expect(page.getByRole('heading', { name: heading, exact: true }).last()).toBeVisible(); await fits(page, button);
  }
  for (const path of ['/cart', '/checkout', '/returns', '/returns/order', '/order-success/order?gateway=phonepe']) { await visit(page, path); await fits(page, path); }
  await visit(page, '/checkout');
  await expect(page.getByTestId('payable-total')).toHaveText('Payable total₹349.00');
  await expect(page.getByRole('button', { name: 'Continue to PhonePe' })).toBeEnabled();
  expect(writes(requests)).toEqual([]);
});

test('admin navigation, inventory layouts, editor and management subpages retain their controls', async ({ page }) => {
  const requests = await fixtureUi(page, { role: 'admin' });
  await visit(page, '/admin');
  await expect(page.getByText('Store Overview', { exact: true })).toBeVisible();
  for (const [button, heading] of [['Products','Product Inventory'], ['Add Product','Create New Product'], ['Artists','Artist Management'], ['Artist Requests','Artist Application Requests'], ['Add Artist','Create New Artist Profile'], ['Customer Orders','Fulfillment Queue'], ['Payouts','Artist Payout Workflow'], ['Admin Management','Admin Management'], ['Summary','Store Overview']]) {
    await page.locator('.admin-nav').getByRole('button', { name: button, exact: true }).click();
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible(); await fits(page, `admin ${button}`);
  }
  await page.locator('.admin-nav').getByRole('button', { name: 'Products', exact: true }).click();
  await page.getByRole('button', { name: 'Grid', exact: true }).click(); await fits(page, 'admin grid');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Edit Artwork', exact: true })).toBeVisible(); await fits(page, 'admin editor');
  await visit(page, '/admin/returns'); await page.getByRole('button', { name: /request-reference/ }).click();
  await expect(page.getByRole('textbox', { name: /Review notes/ })).toBeVisible(); await fits(page, 'admin return detail');
  await expect(page.locator('.app-shell')).toHaveAttribute('data-audience', 'staff');
  await expect(page.getByRole('link', { name: /Shopping bag/ })).toHaveCount(0);
  expect(writes(requests)).toEqual([]);
});

test('artist routes and workspace tabs use the same theme without changing artist operations', async ({ page }) => {
  const requests = await fixtureUi(page, { role: 'artist' });
  await visit(page, '/artist-dashboard');
  for (const [button, heading] of [['Artworks','Artwork Management'], ['Orders','Fulfillment & Orders'], ['Analytics','Analytics Overview'], ['Earnings','Total Earnings'], ['Profile','Artist Profile']]) {
    await page.getByRole('button', { name: new RegExp(button) }).filter({ hasNotText: 'Add' }).first().click();
    // Some tabs have data-driven headings; each must render without overflowing or crashing.
    await expect(page.locator('main')).toContainText(heading === 'Analytics Overview' ? 'Analytics' : heading === 'Total Earnings' ? 'Earnings' : heading);
    await fits(page, `artist ${button}`);
  }
  for (const path of ['/artist-profile/edit', '/artist-earnings', '/artist/artist', '/']) { await visit(page, path); await fits(page, path); }
  await expect(page.locator('.app-shell')).toHaveAttribute('data-audience', 'staff');
  expect(writes(requests)).toEqual([]);
});

test('dark mode remains readable across customer forms and policy pages', async ({ page }) => {
  await fixtureUi(page, { role: 'customer', theme: 'dark' });
  for (const path of ['/login', '/register', '/product/art', '/checkout', '/profile', '/returns/order', '/shipping-policy', '/contact-us']) {
    await visit(page, path); await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.locator('.app-shell')).toHaveCSS('background-color', 'rgb(33, 31, 35)');
    const input = page.locator('main input:not([type=checkbox]):not([type=radio]):visible').first();
    if (await input.count()) { await expect(input).toHaveCSS('background-color', 'rgb(41, 38, 44)'); await expect(input).toHaveCSS('color', 'rgb(244, 238, 229)'); }
    await fits(page, `${path} dark`);
  }
});

test('admin dark mode, menu keyboard behavior and logout remain available', async ({ page }) => {
  await fixtureUi(page, { role: 'admin', theme: 'dark' });
  for (const path of ['/admin', '/admin/returns']) { await visit(page, path); await expect(page.locator('.app-shell')).toHaveCSS('background-color', 'rgb(33, 31, 35)'); await fits(page, path); }
  const open = page.getByRole('button', { name: 'Open menu' }); await open.click();
  const dialog = page.getByRole('dialog', { name: 'Administration' }); await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Log out', exact: true })).toBeVisible();
  await page.keyboard.press('Escape'); await expect(open).toBeFocused();
});

test('narrow customer and admin layouts keep page scrolling separate from wide tables', async ({ page }) => {
  await fixtureUi(page, { role: 'admin' });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 }); await visit(page, '/admin'); await fits(page, `admin ${width}`);
    await page.locator('.admin-nav').getByRole('button', { name: 'Products', exact: true }).click(); await fits(page, `inventory ${width}`);
    const table = page.locator('.inventory-table-container'); await expect(table).toHaveCSS('overflow-x', 'auto');
    await visit(page, '/admin/returns'); await page.getByRole('button', { name: /request-reference/ }).click(); await fits(page, `return ${width}`);
  }
});

test('guest and customer navigation still enforce admin and checkout access restrictions', async ({ page }) => {
  await fixtureUi(page, { filledCart: false }); await page.goto('/admin'); await expect(page).toHaveURL('/');
  await page.goto('/admin/returns'); await expect(page).toHaveURL('/');
  await page.goto('/checkout'); await expect(page).toHaveURL('/login');
  await expect(page.getByRole('button', { name: 'Login', exact: true })).toBeVisible();
});

test('policy navigation keeps each public URL, heading and active section aligned', async ({ page }) => {
  await fixtureUi(page); await visit(page, '/shipping-policy');
  for (const [button, path, heading] of [['Privacy Policy','/privacy-policy','Privacy Policy'], ['Return, Refund & Cancellation Policy','/return-refund-cancellation-policy','Returns, Refunds & Cancellations'], ['Terms & Conditions','/terms-and-conditions','Terms & Conditions'], ['Shipping Policy','/shipping-policy','Shipping Policy']]) {
    const target = page.locator('main button').filter({ hasText: button });
    // Labels are taken from the existing section navigation, without changing policy terms.
    const alternative = button.startsWith('Return') ? page.locator('main button').filter({ hasText: /Return.*Refund/ }) : target;
    await alternative.first().click(); await expect(page).toHaveURL(path);
    await expect(page.getByRole('heading', { name: heading, exact: true }).first()).toBeVisible();
    await expect(alternative.first()).toHaveAttribute('aria-current', 'page');
    const sectionName = button.startsWith('Return') ? 'Return & Refund Policy' : button;
    const section = page.locator('.custom-scrollbar h3').filter({ hasText: sectionName });
    await expect.poll(async () => {
      const pane = await page.locator('.custom-scrollbar').boundingBox(); const title = await section.boundingBox();
      return Boolean(pane && title && title.y >= pane.y - 1 && title.y < pane.y + pane.height);
    }).toBe(true);
  }
});

test('mobile account menu and notifications remain inside the viewport', async ({ page }) => {
  await fixtureUi(page, { role: 'customer' }); await page.setViewportSize({ width: 390, height: 844 }); await visit(page, '/profile');
  await page.getByRole('button', { name: 'Open menu' }).click();
  const menu = page.getByRole('dialog', { name: 'Explore Artopus' }); await menu.getByRole('button', { name: 'Notifications', exact: true }).click();
  await expect(menu.getByText('No notifications yet.', { exact: true })).toBeVisible();
  const widths = await menu.evaluate((element) => ({ client: element.clientWidth, scroll: element.scrollWidth })); expect(widths.scroll).toBeLessThanOrEqual(widths.client);
  await page.keyboard.press('Escape'); await expect(menu).not.toBeVisible();
});

test('customer accounts still cannot enter admin pages', async ({ page }) => {
  await fixtureUi(page, { role: 'customer' });
  for (const path of ['/admin', '/admin/returns']) { await page.goto(path); await expect(page).toHaveURL('/'); }
});
