import { test, expect, type Page } from '@playwright/test';

const address = { street: 'Fixture street', city: 'Bengaluru', state: 'Karnataka', zip: '560064', country: 'India' };
const item = { id: 'product::painting', productId: 'product', title: 'Test merchandise', price: 10, quantity: 2, type: 'merchandise', stockQuantity: 5, image: '' };
const policy = { version: 'test-policy', operationalApproved: true, processingMinDays: 2, processingMaxDays: 5, deliveryMinDays: 5, deliveryMaxDays: 7, refundInitiationBusinessDays: 5, grievanceAcknowledgementHours: 48, grievanceResolutionMonths: 1 };
const quote = { fingerprint: 'a'.repeat(64), subtotal: 200, discountAmount: 0, taxAmount: 0, shippingAmount: 99, totalAmount: 299, canPay: true,
  items: [{ title: item.title, quantity: 2, buyerOptionLabel: 'Standard', purchasePolicy: { discretionaryEligible: true, customTimeline: '' } }] };
async function fixture(page: Page, options: { status?: string; paymentError?: boolean; cart?: object[]; personalizedPrint?: boolean } = {}) {
  await page.addInitScript(({ cart, address }) => {
    if (sessionStorage.getItem('fixture-initialized')) return;
    sessionStorage.setItem('fixture-initialized', 'true');
    localStorage.setItem('token', 'isolated-mock-token'); localStorage.setItem('cart', JSON.stringify(cart));
    localStorage.setItem('pending-cart:test-order', JSON.stringify([{ id: 'product::painting', quantity: 1 }]));
    sessionStorage.setItem('checkout-address', JSON.stringify(address));
  }, { cart: options.cart || [item], address });
  const order = { _id: 'test-order', items: [{ productId: 'product', title: item.title, price: 100, quantity: 1 }], totalAmount: 199,
    status: options.status || 'created', shippingAmount: 99, createdAt: '2026-11-18T10:00:00Z', policyVersion: policy.version, policySnapshot: policy };
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === 'gateway.invalid') return route.fulfill({ contentType: 'text/html', body: '<h1>Mock gateway</h1>' });
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return route.abort();
    const path = url.pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/auth/me') return route.fulfill({ json: { id: 'buyer', name: 'Test buyer', email: 'buyer@test.invalid', role: 'customer', shippingAddress: address } });
    if (path === '/api/commerce-policy') return route.fulfill({ json: policy });
    if (path === '/api/payments/quote') return route.fulfill({ json: quote });
    if (path === '/api/payments/create-intent') return route.fulfill(options.paymentError ? { status: 502, json: { message: 'Payment gateway unavailable. Your cart is saved.' } } : { json: { provider: 'phonepe', orderId: 'test-order', totalAmount: 299, redirectUrl: 'https://gateway.invalid/pay' } });
    if (path.includes('/phonepe/status/')) return route.fulfill({ json: { order, providerStatus: order.status === 'failed' ? 'failed' : order.status === 'created' ? 'unknown' : 'succeeded' } });
    if (path === '/api/orders/test-order') return route.fulfill({ json: order });
    if (path === '/api/notifications') return route.fulfill({ json: { notifications: [], unreadCount: 0 } });
    if (path === '/api/collections') return route.fulfill({ json: [] });
    if (path === '/api/products/art') return route.fulfill({ json: { _id: 'art', title: 'Variant test', description: 'Fixture artwork', imageUrl: '', type: 'original-artwork', price: 1000, stockQuantity: 1, variants: [
      { category: 'Original', price: 1000, stockQuantity: 1 }, { category: 'Print on Demand', size: 'A4', price: 100, stockQuantity: 2, isPersonalized: options.personalizedPrint, customTimeline: options.personalizedPrint ? 'Production ten business days, delivery five to seven business days after dispatch.' : '' },
    ] } });
    if (path === '/api/reviews/product/art') return route.fulfill({ json: { reviews: [], summary: { averageRating: 0, totalReviews: 0 } } });
    if (path === '/api/products/art/related') return route.fulfill({ json: [] });
    if (path === '/api/page-views' || path === '/api/auth/shipping-address') return route.fulfill({ json: {} });
    return route.fulfill({ status: 404, json: { message: 'Unmocked test endpoint' } });
  });
}

test('checkout shows one authoritative payable total and keeps cart on gateway errors', async ({ page }) => {
  await fixture(page, { paymentError: true }); await page.goto('/checkout');
  await expect(page.getByTestId('payable-total')).toHaveText('Payable total₹299.00');
  await expect(page.getByRole('button', { name: 'Continue to PhonePe' })).toBeEnabled();
  await page.getByRole('button', { name: 'Continue to PhonePe' }).click();
  await expect(page.getByRole('alert')).toContainText('Payment gateway unavailable');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cart')!))).toEqual([item]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
test('redirect to mocked PhonePe preserves cart and records the purchased quantities', async ({ page }) => {
  await fixture(page); await page.goto('/checkout');
  await expect(page.getByRole('button', { name: 'Continue to PhonePe' })).toBeEnabled();
  const request = page.waitForRequest('**/api/payments/create-intent');
  await page.getByRole('button', { name: 'Continue to PhonePe' }).click();
  expect((await request).postDataJSON().quoteFingerprint).toBe(quote.fingerprint);
  await expect(page.getByRole('heading', { name: 'Mock gateway' })).toBeVisible();
  // Inspect the originating storage through a same-origin document; no payment provider is contacted.
  await page.goto('/cart');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cart')!))).toEqual([item]);
});
for (const status of ['created', 'failed']) test(`${status} payment preserves cart and shows its actual state`, async ({ page }) => {
  await fixture(page, { status }); await page.goto('/order-success/test-order?gateway=phonepe');
  await expect(page.getByRole('heading', { name: status === 'created' ? 'Payment awaiting verification' : 'Payment unsuccessful or cancelled' })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cart')!))).toEqual([item]);
  await expect(page.getByText('Delivery processing starts after payment is verified.')).toBeVisible();
});
test('verified shipped order removes only purchased quantities, once', async ({ page }) => {
  const unrelated = { ...item, id: 'other', productId: 'other', title: 'Another product', quantity: 1 };
  await fixture(page, { status: 'shipped', cart: [item, unrelated] });
  await page.goto('/order-success/test-order?gateway=phonepe'); await expect(page.getByRole('heading', { name: 'Payment verified' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('cart')!))).toEqual([{ ...item, quantity: 1 }, unrelated]);
  await page.reload(); await expect(page.getByRole('heading', { name: 'Payment verified' })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cart')!))).toEqual([{ ...item, quantity: 1 }, unrelated]);
});
for (const personalizedPrint of [false, true]) test(`selected print eligibility follows the variant (personalized=${personalizedPrint})`, async ({ page }) => {
  await fixture(page, { personalizedPrint }); await page.goto('/product/art');
  await expect(page.getByRole('heading', { name: 'Variant Test', exact: true })).toBeVisible();
  await expect(page.getByTestId('option-return-policy')).toContainText('excluded from discretionary returns');
  await page.getByRole('button', { name: /A4 Print/ }).click();
  await expect(page.getByTestId('option-return-policy')).toContainText(personalizedPrint ? 'excluded from discretionary returns' : 'within seven calendar days of actual delivery');
  await expect(page.getByText('0 / 5', { exact: true })).toHaveCount(0);
});
test('existing shipping and return URLs expose the approved terms', async ({ page }) => {
  await fixture(page); await page.goto('/shipping-policy');
  await expect(page.getByText('A fixed ₹99 shipping charge applies once per order, not per item.', { exact: false })).toBeVisible();
  await page.goto('/return-refund-cancellation-policy');
  await expect(page.getByText('Non-personalized prints and standard merchandise are eligible for discretionary returns requested within seven calendar days from actual delivery.', { exact: false })).toBeVisible();
});
