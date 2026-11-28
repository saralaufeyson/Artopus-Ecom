import { test, expect, type Page } from '@playwright/test';

const original = { category: 'Original', price: 1000, stockQuantity: 1 };
const print = { category: 'Print on Demand', size: 'A4', price: 250, stockQuantity: 2 };
const base = { type: 'original-artwork', imageUrl: '/fixture-art.svg', price: 1000, stockQuantity: 1, inventoryStatus: 'available', category: 'Painting', artistName: 'Fixture artist' };
const products = [
  { ...base, _id: 'both', title: 'A quiet landscape', variants: [original, print] },
  { ...base, _id: 'prints', title: 'Print study', stockQuantity: 0, variants: [print] },
  { ...base, _id: 'sold', title: 'Sold artwork', stockQuantity: 0, inventoryStatus: 'sold', variants: [{ ...original, stockQuantity: 0 }, { ...print, stockQuantity: 0 }] },
  { ...base, _id: 'outprint', title: 'Original available', variants: [original, { ...print, price: 100, stockQuantity: 0 }] },
  { ...base, _id: 'reserved', title: 'Reserved original', inventoryStatus: 'reserved', variants: [original, print] },
];
const facets = { categories: ['Painting'], artists: [{ value: 'Fixture artist', label: 'Fixture artist' }], mediums: ['Acrylic'], styles: ['Nature'], colors: ['Blue'], subjects: ['Landscape'], moods: ['Calm'], sizes: ['A4'], availability: ['available', 'sold-out'] };
async function fixture(page: Page, options: { error?: boolean; empty?: boolean; paginated?: boolean; admin?: boolean } = {}) {
  const requests: URL[] = [];
  await page.addInitScript(({ admin }) => { localStorage.setItem('artopus-theme', 'light'); if (admin) localStorage.setItem('token', 'mock-admin'); }, { admin: options.admin });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return route.abort();
    if (url.pathname === '/fixture-art.svg') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d9c5ab"/></svg>' });
    if (!url.pathname.startsWith('/api/')) return route.continue();
    requests.push(url);
    if (url.pathname === '/api/products/facets') return route.fulfill({ json: facets });
    if (url.pathname === '/api/products') {
      if (options.error) return route.fulfill({ status: 503, json: { message: 'Fixture unavailable' } });
      let rows = options.empty ? [] : products;
      const format = url.searchParams.get('format');
      if (format) rows = rows.filter((p) => p.variants.some((v) => v.category === (format === 'print' ? 'Print on Demand' : 'Original')));
      if (url.searchParams.get('inStock') === 'true') rows = rows.filter((p) => p.inventoryStatus !== 'sold');
      const q = url.searchParams.get('q')?.toLowerCase();
      if (q) rows = rows.filter((p) => p.title.toLowerCase().includes(q));
      const pageNumber = Number(url.searchParams.get('page') || 1);
      if (options.paginated) rows = [products[pageNumber - 1] || products[0]];
      return route.fulfill({ json: { data: rows, pagination: { total: options.paginated ? 24 : rows.length, page: pageNumber, pages: options.paginated ? 2 : 1, limit: 12 } } });
    }
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { id: 'admin', name: 'Fixture admin', email: 'fixture@test.invalid', role: 'admin' } });
    if (url.pathname === '/api/notifications') return route.fulfill({ json: { notifications: [], unreadCount: 0 } });
    if (url.pathname === '/api/collections') return route.fulfill({ json: [] });
    if (url.pathname === '/api/page-views') return route.fulfill({ json: {} });
    return route.fulfill({ status: 404, json: { message: 'Unmocked fixture endpoint' } });
  });
  return requests;
}
const cards = (page: Page) => page.getByTestId('product-card');

test('homepage exposes a real purchase destination, price and format in the first mobile viewport', async ({ page }) => {
  await fixture(page); await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/');
  const first = cards(page).first(); await expect(first.getByRole('link', { name: 'Choose format', exact: true })).toBeVisible();
  await expect(first).toContainText('From ₹250.00'); await expect(first).toContainText('A4 print');
  const bounds = await first.boundingBox(); expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(844);
  const firstImage = await first.locator('img').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0);
  expect(firstImage).toBe(true);
  const second = await cards(page).nth(1).boundingBox(); expect(Math.abs(bounds!.y - second!.y)).toBeLessThan(2);
  await expect(page.getByRole('link', { name: 'Shop originals', exact: true })).toHaveAttribute('href', '/shop?format=original');
  await expect(page.getByRole('link', { name: 'Shop art prints', exact: true })).toHaveAttribute('href', '/shop?format=print');
  await expect(page.getByRole('link', { name: /Explore the academy/ })).toHaveAttribute('href', 'https://learn.artopusindia.com');
  const academy = await page.locator('.store-academy').boundingBox(); expect(academy!.y).toBeGreaterThan(bounds!.y + bounds!.height);
  await expect(page.getByText(/free shipping|50,000|museum.quality|certified|best seller/i)).toHaveCount(0);
});

test('cards use available option prices and preserve sold product URLs without fake purchase claims', async ({ page }) => {
  const requests = await fixture(page); await page.goto('/shop'); await expect(cards(page)).toHaveCount(5);
  const originalCard = page.locator('[data-product-id="outprint"]');
  await expect(originalCard.locator('.commerce-card-price')).toHaveText('₹1,000.00');
  await expect(originalCard.locator('.commerce-card-format')).toHaveText('Original painting');
  const sold = page.locator('[data-product-id="sold"]'); await expect(sold).toContainText('Unavailable');
  await expect(sold.getByRole('link', { name: 'View artwork', exact: true })).toHaveAttribute('href', '/product/sold');
  await expect(page.getByRole('button', { name: /add to cart/i })).toHaveCount(0);
  await expect(page.locator('[aria-label*="rating"], .star-rating')).toHaveCount(0);
  expect(requests.some((url) => url.pathname.startsWith('/api/payments'))).toBe(false);
});

test('original and print tabs query the whole catalog and show matching format prices', async ({ page }) => {
  const requests = await fixture(page); await page.goto('/shop');
  await page.locator('.store-shop-tabs').getByRole('link', { name: 'Art prints', exact: true }).click();
  await expect(page).toHaveURL(/format=print/); await expect(cards(page)).toHaveCount(5);
  await expect(cards(page).first().locator('.commerce-card-price')).toHaveText('₹250.00');
  await expect(cards(page).first().locator('.commerce-card-format')).toHaveText('A4 print');
  await expect.poll(() => requests.some((url) => url.searchParams.get('format') === 'print')).toBe(true);
  await page.locator('.store-shop-tabs').getByRole('link', { name: 'Original paintings' }).click();
  await expect(cards(page)).toHaveCount(4); await expect(cards(page).first().locator('.commerce-card-price')).toHaveText('₹1,000.00');
  await page.goBack(); await expect(page).toHaveURL(/format=print/); await expect(cards(page).first().locator('.commerce-card-format')).toHaveText('A4 print');
});

test('all existing facets remain accessible and mobile changes apply only on confirmation', async ({ page }, testInfo) => {
  const requests = await fixture(page); await page.goto('/shop'); await expect(cards(page)).toHaveCount(5);
  const mobile = testInfo.project.name === 'mobile';
  if (mobile) await page.getByRole('button', { name: 'Filters', exact: true }).click();
  const panel = mobile ? page.getByRole('dialog', { name: 'Filters', exact: true }) : page.getByRole('complementary', { name: 'Catalog filters' });
  const groups = [['Category','Painting','category'], ['Artist','Fixture artist','artist'], ['Medium','Acrylic','medium'], ['Style','Nature','style'], ['Color','Blue','color'], ['Subject','Landscape','subject'], ['Mood','Calm','mood'], ['Size','A4','size'], ['Availability','Available','availability']];
  for (const [title, value] of groups) {
    const section = panel.locator('details').filter({ has: page.locator('summary', { hasText: new RegExp(`^${title}`) }) });
    if (!(await section.getAttribute('open') !== null)) await section.locator('summary').click();
    await section.getByRole('checkbox', { name: value, exact: true }).click();
    await expect(section.getByRole('checkbox', { name: value, exact: true })).toBeChecked();
  }
  const priceGroup = panel.locator('details').filter({ has: page.locator('summary', { hasText: 'Listing price' }) });
  await priceGroup.locator('summary').click(); await panel.getByLabel('Minimum price').fill('100'); await panel.getByLabel('Maximum price').fill('2000');
  if (mobile) { expect(new URL(page.url()).search).toBe(''); await panel.getByRole('button', { name: 'Apply filters' }).click(); }
  await expect(cards(page)).toHaveCount(5);
  await expect.poll(() => requests.filter((url) => url.pathname === '/api/products').at(-1)?.searchParams.get('maxPrice')).toBe('2000');
  const applied = new URL(page.url()); for (const [, value, key] of groups) expect(applied.searchParams.get(key)).toBe(key === 'availability' ? value.toLowerCase() : value);
  expect(applied.searchParams.get('minPrice')).toBe('100');
});

test('Escape discards mobile filter edits and restores focus', async ({ page }) => {
  await fixture(page); await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/shop');
  const trigger = page.getByRole('button', { name: 'Filters', exact: true }); await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Filters', exact: true });
  await dialog.getByRole('checkbox', { name: 'Painting', exact: true }).check(); await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible(); await expect(trigger).toBeFocused(); expect(new URL(page.url()).search).toBe('');
  await trigger.click(); await expect(dialog.getByRole('checkbox', { name: 'Painting', exact: true })).not.toBeChecked();
});

test('search, URL reload and browser Back retain the current browsing state', async ({ page }) => {
  await fixture(page); await page.goto('/shop?style=Nature&sort=title_asc'); await expect(cards(page)).toHaveCount(5);
  await page.getByRole('textbox', { name: 'Search artworks', exact: true }).fill('quiet'); await expect(cards(page)).toHaveCount(1);
  await expect(cards(page).first()).toContainText('A quiet landscape');
  await page.reload(); await expect(cards(page)).toHaveCount(1); await expect(page.getByRole('textbox', { name: 'Search artworks', exact: true })).toHaveValue('quiet');
  await page.locator('.store-shop-tabs').getByRole('link', { name: 'Art prints', exact: true }).click();
  await expect(page).toHaveURL(/format=print/); await page.goBack();
  expect(new URL(page.url()).searchParams.get('style')).toBe('Nature'); expect(new URL(page.url()).searchParams.get('format')).toBeNull();
  await expect(page.getByLabel('Sort artworks')).toHaveValue('title_asc');
});

test('pagination visits all pages without duplicating earlier results and survives reload', async ({ page }) => {
  await fixture(page, { paginated: true }); await page.goto('/shop?format=print');
  await expect(cards(page)).toHaveCount(1); await expect(cards(page).first()).toContainText('A quiet landscape');
  await page.getByRole('button', { name: 'Next', exact: true }).click(); await expect(cards(page).first()).toContainText('Print study');
  await expect(page).toHaveURL(/page=2/); await page.reload(); await expect(cards(page).first()).toContainText('Print study');
  await page.getByRole('button', { name: 'Previous', exact: true }).click(); await expect(cards(page).first()).toContainText('A quiet landscape');
});

test('theme controls work through the compact menu and keyboard focus is contained', async ({ page }) => {
  await fixture(page); await page.goto('/');
  const open = page.getByRole('button', { name: 'Open menu', exact: true }); await open.click();
  const dialog = page.getByRole('dialog', { name: 'Explore Artopus' }); await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Toggle theme' }).click(); await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.locator('.store-page')).toHaveCSS('background-color', 'rgb(33, 31, 35)');
  await page.keyboard.press('Escape'); await expect(open).toBeFocused();
});

for (const state of ['error', 'empty'] as const) test(`${state} catalog has an honest recovery state`, async ({ page }) => {
  await fixture(page, { [state]: true }); await page.goto('/');
  await expect(page.getByText(state === 'error' ? 'We couldn’t load the collection.' : 'No available artworks are listed right now.', { exact: true })).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await page.goto('/shop?style=Nature');
  await expect(page.getByRole('heading', { name: state === 'error' ? 'We couldn’t load the collection.' : 'No artworks found', exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('style')).toBe('Nature');
});

test('buyer pages fit narrow, tablet and desktop widths without hiding filters', async ({ page }) => {
  await fixture(page);
  for (const width of [320, 360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/', '/shop']) {
      await page.goto(path); await expect(cards(page).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} at ${width}px`).toBe(true);
    }
  }
});

test('admin retains its navigation within the shared visual shell', async ({ page }) => {
  await fixture(page, { admin: true }); await page.goto('/');
  await expect(page.locator('a[href="/admin"]').first()).toBeAttached();
  await expect(page.locator('.app-shell')).toHaveAttribute('data-audience', 'staff'); await expect(page.locator('.store-header')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Shopping bag', exact: true })).toHaveCount(0);
});

test('a late search response cannot replace the latest results', async ({ page }) => {
  await fixture(page); await page.goto('/shop'); await expect(cards(page)).toHaveCount(5);
  let finishSlow: () => void;
  const slowFinished = new Promise<void>((resolve) => { finishSlow = resolve; });
  await page.route('**/api/products?**', async (route) => {
    if (new URL(route.request().url()).searchParams.get('q') !== 'quiet') return route.fallback();
    await new Promise((resolve) => setTimeout(resolve, 700));
    try { await route.fulfill({ json: { data: [products[0]], pagination: { total: 1, page: 1, pages: 1, limit: 12 } } }); }
    finally { finishSlow(); }
  });
  const slowRequest = page.waitForRequest((request) => new URL(request.url()).searchParams.get('q') === 'quiet');
  await page.getByRole('textbox', { name: 'Search artworks', exact: true }).fill('quiet'); await slowRequest;
  await page.getByRole('textbox', { name: 'Search artworks', exact: true }).fill('Print study');
  await expect(cards(page)).toHaveCount(1); await expect(cards(page).first()).toContainText('Print study');
  await slowFinished; await expect(cards(page).first()).toContainText('Print study');
});

test('legacy formats and standard merchandise keep their actual displayed purchase options', async ({ page }) => {
  await fixture(page);
  await page.route('**/api/products?**', (route) => route.fulfill({ json: { data: [
    { ...base, _id: 'legacy', title: 'Legacy choices', variants: [], printPrice: 50, outlineSketchPrice: 300, coloringPrice: 400 },
    { ...base, _id: 'merch', title: 'Standard merchandise', type: 'merchandise', variants: [], price: 70, stockQuantity: 4 },
  ], pagination: { total: 2, page: 1, pages: 1, limit: 12 } } }));
  await page.goto('/shop'); await expect(cards(page)).toHaveCount(2);
  await expect(page.locator('[data-product-id="legacy"] .commerce-card-price')).toHaveText('From ₹300.00');
  await expect(page.locator('[data-product-id="legacy"] .commerce-card-format')).toHaveText('Outline sketch · 3 available formats');
  await expect(page.locator('[data-product-id="merch"] .commerce-card-price')).toHaveText('₹70.00');
  await expect(page.locator('[data-product-id="merch"] .commerce-card-format')).toHaveText('Standard');
});

test('homepage retry recovers without adding placeholder products', async ({ page }) => {
  await fixture(page, { error: true }); await page.goto('/');
  await expect(page.getByText('We couldn’t load the collection.', { exact: true })).toBeVisible();
  await page.route('**/api/products?**', (route) => route.fulfill({ json: { data: [products[0]] } }));
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(cards(page)).toHaveCount(1); await expect(cards(page).first()).toContainText('A quiet landscape');
});

test('rapid listing-price edits preserve both bounds and existing filters', async ({ page }) => {
  await fixture(page); await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto('/shop?category=Painting');
  await expect(cards(page)).toHaveCount(5);
  const panel = page.getByRole('complementary', { name: 'Catalog filters' });
  await panel.locator('summary').filter({ hasText: 'Listing price' }).click();
  // Dispatch two real input events in one browser turn, before a router render can commit.
  await page.evaluate(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    for (const [label, value] of [['Minimum price', '100'], ['Maximum price', '2000']]) {
      const input = document.querySelector(`aside input[aria-label="${label}"]`) as HTMLInputElement;
      setter.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({ category: 'Painting', minPrice: '100', maxPrice: '2000' });
  await expect(panel.getByLabel('Minimum price')).toHaveValue('100'); await expect(panel.getByLabel('Maximum price')).toHaveValue('2000');
});
