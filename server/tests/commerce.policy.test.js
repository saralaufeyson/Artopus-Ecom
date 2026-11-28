import { createHash, randomUUID } from 'node:crypto';
import { jest } from '@jest/globals';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { StandardCheckoutClient, Env } from '@phonepe-pg/pg-sdk-node';
import app from '../app.js';
import { setupTestDB, teardownTestDB } from './setup.js';
import User from '../models/User.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Return from '../models/Return.js';
import CommercePolicy from '../models/CommercePolicy.js';
import TaxConfig from '../models/TaxConfig.js';
import Coupon from '../models/Coupon.js';
import { setPhonePeClientForTests } from '../utils/phonepe.js';
import { setStripeForTests } from '../routes/payments.js';
import { discretionaryEligibility, returnDeadline } from '../utils/commercePolicy.js';

const client = new StandardCheckoutClient('isolated', 'isolated', 1, Env.SANDBOX, false);
const address = { street: 'Test only', city: 'Test city', state: 'Test state', zip: '560064', country: 'India' };
const authorization = createHash('sha256').update('callback:password').digest('hex');
let token; let adminToken; let otherToken; let pay; let refundStatus; let buyer;
const auth = (req, admin = false) => req.set('Authorization', `Bearer ${admin ? adminToken : token}`);

beforeAll(async () => {
  await setupTestDB({ replicaSet: true });
  await Return.init();
  buyer = await User.create({ name: 'Policy buyer', email: 'policy@test.invalid', password: 'test', isVerified: true });
  const admin = await User.create({ name: 'Policy owner', email: 'policy-admin@test.invalid', password: 'test', role: 'admin', isVerified: true });
  const other = await User.create({ name: 'Other buyer', email: 'other-policy@test.invalid', password: 'test', isVerified: true });
  token = jwt.sign({ id: buyer._id }, process.env.JWT_SECRET);
  adminToken = jwt.sign({ id: admin._id }, process.env.JWT_SECRET);
  otherToken = jwt.sign({ id: other._id }, process.env.JWT_SECRET);
});
beforeEach(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', ENABLE_MOCK_PAYMENTS: 'false', PHONEPE_CLIENT_ID: 'isolated', PHONEPE_CLIENT_SECRET: 'isolated', PHONEPE_CLIENT_VERSION: '1', PHONEPE_CALLBACK_USERNAME: 'callback', PHONEPE_CALLBACK_PASSWORD: 'password' });
  setStripeForTests(null); setPhonePeClientForTests(client);
  pay = jest.spyOn(client, 'pay').mockResolvedValue({ redirectUrl: 'https://gateway.invalid/pay' });
  refundStatus = jest.spyOn(client, 'getRefundStatus').mockRejectedValue(new Error('No provider response mocked'));
  await CommercePolicy.deleteMany({}); await TaxConfig.deleteMany({});
  await CommercePolicy.create({ version: randomUUID(), operationalApproved: true, serviceablePincodes: ['560064'] });
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); await teardownTestDB(); });
async function product(extra = {}) {
  return Product.create({ title: 'Test product', description: 'Isolated fixture', category: 'Test', type: 'merchandise', price: 100, stockQuantity: 10, imageUrl: 'https://images.invalid/test.jpg', ...extra });
}
const quote = (items, shippingAddress = address) => auth(request(app).post('/api/payments/quote')).send({ items, shippingAddress });
const attempt = (items, extra = {}) => auth(request(app).post('/api/payments/create-intent')).send({ items, shippingAddress: address, ...extra });
async function paidOrder({ variants = false, custom = false, delivered = true, quantity = 1 } = {}) {
  const p = await product(variants ? { type: 'original-artwork', price: 1000, stockQuantity: 1, variants: [
    { category: 'Original', price: 1000, stockQuantity: 1 },
    { category: 'Print on Demand', size: 'A4', price: 100, stockQuantity: 10, isCustom: custom, customTimeline: custom ? 'Production 10 business days; estimated delivery 5–7 business days after dispatch.' : '' },
  ] } : { isCustom: custom, customTimeline: custom ? 'Production 10 business days; estimated delivery 5–7 business days after dispatch.' : '' });
  const items = variants ? [{ productId: String(p._id), quantity: 1, buyerOption: 'painting' }, { productId: String(p._id), quantity, buyerOption: 'print-a4' }] : [{ productId: String(p._id), quantity }];
  const response = await attempt(items); expect(response.status).toBe(200);
  let order = await Order.findById(response.body.orderId);
  const callback = await request(app).post('/api/payments/phonepe/webhook').set('Authorization', authorization).set('Content-Type', 'application/json')
    .send(JSON.stringify({ event: 'checkout.order.completed', payload: { merchantOrderId: order.paymentIntentId, amount: Math.round(order.totalAmount * 100), state: 'COMPLETED' } }));
  expect(callback.status).toBe(200);
  order = await Order.findById(order._id); expect(order.status).toBe('succeeded');
  // Simulate an older purchase: eligibility must follow delivery, not order creation.
  // createdAt is immutable in Mongoose; write the historical fixture directly in this isolated DB.
  await Order.collection.updateOne({ _id: order._id }, { $set: { createdAt: new Date(Date.now() - 90 * 86400000) } });
  order = await Order.findById(order._id);
  if (delivered) {
    const at = new Date(Date.now() - 86400000);
    order.items.forEach((item) => { item.dispatchedAt = new Date(at - 86400000); item.deliveredAt = at; });
    order.deliveredAt = at; order.status = 'delivered'; await order.save();
  }
  return { order, product: p };
}
function submit(order, reason = 'changed_mind', items = null, extra = {}) {
  return auth(request(app).post('/api/returns')).send({ orderId: String(order._id), reason, description: 'Test request details', idempotencyKey: randomUUID(),
    items: items || [{ orderItemId: String(order.items.at(-1)._id), quantity: 1 }], ...extra });
}
async function approved(order) {
  const result = await submit(order); expect(result.status).toBe(201);
  const approval = await auth(request(app).put(`/api/returns/${result.body.data._id}/approve`), true).send({}); expect(approval.status).toBe(200);
  return approval.body.data;
}
const verify = (record, body) => auth(request(app).post(`/api/returns/${record._id}/process-refund`), true).send(body);

 test('shipping is ₹99 once for multiple items and quantities, and gateway amount equals quote', async () => {
  const a = await product(); const b = await product({ price: 12.34 });
  const items = [{ productId: String(a._id), quantity: 2 }, { productId: String(b._id), quantity: 3 }];
  const result = await quote(items); expect(result.status).toBe(200);
  expect(result.body).toMatchObject({ subtotal: 237.02, shippingAmount: 99, shippingTaxTreatment: 'inclusive', shippingTaxAmount: null, totalAmount: 336.02 });
  const created = await attempt(items, { quoteFingerprint: result.body.fingerprint }); expect(created.status).toBe(200);
  expect(pay.mock.calls.at(-1)[0].amount).toBe(33602);
  const order = await Order.findById(created.body.orderId);
  expect(order.totalBreakdown.totalAmount).toBe(result.body.totalAmount); expect(order.policyVersion).toBe(result.body.policyVersion);
  expect(order.expectedDeliveryDate).toBeUndefined();
});
test('shipping GST is included, and existing product tax calculation is preserved', async () => {
  await TaxConfig.create({ enableTax: true, rates: [{ state: address.state, rate: 18 }] });
  await CommercePolicy.updateMany({}, { accountantConfirmed: true, shippingGstRate: 18 });
  const p = await product(); const r = await quote([{ productId: String(p._id), quantity: 2 }]);
  expect(r.body).toMatchObject({ taxAmount: 36, shippingAmount: 99, shippingTaxAmount: 15.1, totalAmount: 335 });
  expect(r.body.items.reduce((sum, item) => sum + item.lineTotal, 0) + 99).toBe(335);
});
test.each([{ ...address, country: 'US' }, { ...address, zip: '12345' }])('non-India or invalid PIN addresses cannot start payment', async (shippingAddress) => {
  const p = await product(); const r = await attempt([{ productId: String(p._id), quantity: 1 }], { shippingAddress });
  expect(r.status).toBe(400); expect(pay).not.toHaveBeenCalled();
});
test.each(['unapproved', 'unserviceable'])('checkout fails closed when %s', async (mode) => {
  await CommercePolicy.updateMany({}, mode === 'unapproved' ? { operationalApproved: false } : { serviceablePincodes: [] });
  const p = await product(); const items = [{ productId: String(p._id), quantity: 1 }];
  expect((await quote(items)).body.canPay).toBe(false); expect((await attempt(items)).status).toBe(409); expect(pay).not.toHaveBeenCalled();
});
test('stale quote cannot open a payment with a different total or policy', async () => {
  const p = await product(); const items = [{ productId: String(p._id), quantity: 1 }]; const r = await quote(items);
  await CommercePolicy.updateMany({}, { version: randomUUID() });
  expect((await attempt(items, { quoteFingerprint: r.body.fingerprint })).status).toBe(409); expect(pay).not.toHaveBeenCalled();
});
test('duplicate original aliases and print aliases cannot bypass stock validation', async () => {
  const p = await product({ type: 'original-artwork', stockQuantity: 1, variants: [{ category: 'Original', price: 100, stockQuantity: 1 }, { category: 'Print on Demand', size: 'A4', price: 20, stockQuantity: 1 }] });
  expect((await attempt([{ productId: String(p._id), quantity: 1, buyerOption: 'original' }, { productId: String(p._id), quantity: 1, buyerOption: 'painting' }])).status).toBe(400);
  expect((await attempt([{ productId: String(p._id), quantity: 1, buyerOption: 'print' }, { productId: String(p._id), quantity: 1, buyerOption: 'print-a4' }])).status).toBe(400);
  expect(pay).not.toHaveBeenCalled();
});
test('custom items cannot be purchased before a timeline is recorded', async () => {
  const p = await product({ isPersonalized: true }); expect((await attempt([{ productId: String(p._id), quantity: 1 }])).status).toBe(400); expect(pay).not.toHaveBeenCalled();
});
test('mixed original and print order retains purchased variant eligibility and historical prices', async () => {
  const { order, product: p } = await paidOrder({ variants: true });
  expect(order.items[0].purchasePolicy.discretionaryEligible).toBe(false); expect(order.items[1].purchasePolicy.discretionaryEligible).toBe(true);
  await Product.updateOne({ _id: p._id }, { price: 99999, isCustom: true });
  const r = await submit(order); expect(r.status).toBe(201); expect(r.body.data.requestedAmount).toBe(100); expect(r.body.data.reverseShippingPayer).toBe('customer');
  expect((await submit(order, 'changed_mind', [{ orderItemId: String(order.items[0]._id), quantity: 1 }])).status).toBe(400);
  expect((await Order.findById(order._id)).totalAmount).toBe(1199);
});
test('custom print is excluded from discretionary returns but statutory complaint is accepted', async () => {
  const { order } = await paidOrder({ variants: true, custom: true });
  expect((await submit(order)).status).toBe(400); const r = await submit(order, 'damaged');
  expect(r.status).toBe(201); expect(r.body.data.kind).toBe('statutory'); expect(r.body.data.reverseShippingPayer).toBe('artopus');
});
test('return deadline uses actual delivery calendar date in India, inclusive through day seven', () => {
  expect(returnDeadline('2026-11-01T20:00:00Z').toISOString()).toBe('2026-11-09T18:29:59.999Z');
  const order = { status: 'delivered', createdAt: new Date('2020-01-01'), policySnapshot: { returnCalendarDays: 7 } };
  const item = { purchasePolicy: { discretionaryEligible: true }, deliveredAt: new Date('2026-11-01T20:00:00Z') };
  expect(discretionaryEligibility(order, item, new Date('2026-11-09T18:29:59.999Z')).eligible).toBe(true);
  expect(discretionaryEligibility(order, item, new Date('2026-11-09T18:30:00Z')).eligible).toBe(false);
});
test('expired discretionary window never blocks statutory complaints for original or custom items', async () => {
  const { order } = await paidOrder({ variants: true, custom: true });
  order.items.forEach((item) => { item.deliveredAt = new Date(Date.now() - 30 * 86400000); }); await order.save();
  for (const item of order.items) expect((await submit(order, 'not_as_described', [{ orderItemId: String(item._id), quantity: 1 }])).status).toBe(201);
});
test('discretionary requests need actual delivery; historical terms go to manual review', async () => {
  const { order } = await paidOrder({ delivered: false }); expect((await submit(order)).status).toBe(400);
  order.policySnapshot = undefined; await order.save(); const r = await submit(order); expect(r.status).toBe(201); expect(r.body.data.manualReview).toBe(true);
});
test('ownership, payment status and purchased item quantities are validated', async () => {
  const { order } = await paidOrder();
  expect((await auth(request(app).get(`/api/returns/eligibility/${order._id}`)).set('Authorization', `Bearer ${otherToken}`)).status).toBe(404);
  expect((await submit(order, 'changed_mind', [{ orderItemId: String(order.items[0]._id), quantity: 2 }])).status).toBe(400);
  order.status = 'failed'; await order.save(); expect((await submit(order, 'damaged')).status).toBe(400);
});
test('partial returns reserve only selected units and serialize concurrent overlapping claims', async () => {
  const { order } = await paidOrder({ quantity: 2 });
  const results = await Promise.all([submit(order), submit(order), submit(order)]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 201, 409]);
  const saved = await Order.findById(order._id); expect(saved.items[0].claimedReturnQuantity).toBe(2); expect(saved.claimedRefundPaise).toBe(20000);
});
test('idempotent request retry does not reserve units or money twice', async () => {
  const { order } = await paidOrder(); const key = randomUUID();
  const a = await submit(order, 'changed_mind', null, { idempotencyKey: key }); const b = await submit(order, 'changed_mind', null, { idempotencyKey: key });
  expect(a.status).toBe(201); expect(b.status).toBe(200); expect(b.body.data._id).toBe(a.body.data._id);
  expect((await Order.findById(order._id)).claimedRefundPaise).toBe(10000);
  expect((await submit(order, 'damaged', null, { idempotencyKey: key })).status).toBe(409);
});
test('rejection releases only that partial claim for another request', async () => {
  const { order } = await paidOrder(); const a = await submit(order);
  expect((await auth(request(app).put(`/api/returns/${a.body.data._id}/reject`), true).send({ rejectionReason: 'Documented review' })).status).toBe(200);
  expect((await submit(order)).status).toBe(201);
});
test('full standard cancellation before dispatch includes shipping without inventory double-adjustment', async () => {
  const { order, product: p } = await paidOrder({ delivered: false });
  const before = await Product.findById(p._id); const r = await submit(order, 'cancel'); expect(r.status).toBe(201);
  expect(r.body.data).toMatchObject({ status: 'approved', requestedAmount: 199, approvedAmount: 199, includesShipping: true });
  const saved = await Order.findById(order._id); expect(saved.cancellationStatus).toBe('cancelled'); expect(saved.status).toBe('succeeded');
  expect((await Product.findById(p._id)).stockQuantity).toBe(before.stockQuantity);
  expect((await auth(request(app).patch(`/api/orders/admin/orders/${order._id}/status`), true).send({ status: 'shipped', occurredAt: new Date().toISOString() })).status).toBe(400);
});
test('partial cancellation reserves selected item value once, without imposing an unapproved shipping allocation', async () => {
  const { order } = await paidOrder({ quantity: 2, delivered: false }); const r = await submit(order, 'cancel');
  expect(r.body.data).toMatchObject({ status: 'approved', requestedAmount: 100, includesShipping: false });
  expect((await Order.findById(order._id)).items[0].cancelledQuantity).toBe(1);
});
test('custom cancellation before production is approved; after production requires manual review', async () => {
  const before = await paidOrder({ custom: true, delivered: false }); expect((await submit(before.order, 'cancel')).body.data.status).toBe('approved');
  const after = await paidOrder({ custom: true, delivered: false }); after.order.items[0].productionStartedAt = new Date(); await after.order.save();
  const r = await submit(after.order, 'cancel'); expect(r.body.data).toMatchObject({ status: 'requested', manualReview: true });
  expect((await Order.findById(after.order._id)).items[0].cancelledQuantity).toBe(0);
});
test('post-dispatch cancellation is reviewed manually and late-delivery complaints remain available', async () => {
  const { order } = await paidOrder(); const r = await submit(order, 'cancel'); expect(r.body.data.manualReview).toBe(true); expect(r.body.data.status).toBe('requested');
  expect((await submit(order, 'late_delivery')).status).toBe(201);
});
test('grievance can be submitted without an order and is privately trackable with acknowledgement and resolution', async () => {
  const r = await auth(request(app).post('/api/returns')).send({ reason: 'grievance', description: 'Need statutory assistance', idempotencyKey: randomUUID() }); expect(r.status).toBe(201);
  const record = r.body.data; expect(new Date(record.acknowledgementDueAt) - new Date(record.createdAt)).toBeLessThanOrEqual(48 * 3600000);
  expect((await request(app).get(`/api/returns/${record._id}`).set('Authorization', `Bearer ${otherToken}`)).status).toBe(404);
  expect((await auth(request(app).put(`/api/returns/${record._id}/acknowledge`), true).send({})).body.data.acknowledgedAt).toBeTruthy();
  expect((await auth(request(app).put(`/api/returns/${record._id}/resolve`), true).send({ resolution: 'Documented customer response' })).body.data.status).toBe('resolved');
});
test('no refund is fabricated without provider confirmation or documented completed manual evidence', async () => {
  const { order } = await paidOrder(); const record = await approved(order);
  expect((await verify(record, {})).status).toBe(400); expect((await verify(record, { merchantRefundId: 'test-refund' })).status).toBe(502);
  const saved = await Return.findById(record._id); expect(saved.status).toBe('approved'); expect(saved.refundVerifiedAt).toBeUndefined();
});
test.each([{ state: 'PENDING' }, { state: 'FAILED' }])('uncompleted provider refund stays pending: %s', async (result) => {
  const { order } = await paidOrder(); const record = await approved(order);
  refundStatus.mockResolvedValue({ merchantRefundId: record._id, originalMerchantOrderId: order.paymentIntentId, amount: 10000, ...result });
  const r = await verify(record, { merchantRefundId: record._id }); expect(r.status).toBe(202); expect(r.body.data.refundVerifiedAt).toBeUndefined(); expect(r.body.data.status).toBe(result.state === 'FAILED' ? 'refund_failed' : 'refund_pending');
});
test.each([{ amount: 9999 }, { originalMerchantOrderId: 'different-order' }, { merchantRefundId: 'different-refund' }])('incorrect provider refund confirmation is rejected: %s', async (mismatch) => {
  const { order } = await paidOrder(); const record = await approved(order);
  refundStatus.mockResolvedValue({ merchantRefundId: record._id, originalMerchantOrderId: order.paymentIntentId, amount: 10000, state: 'COMPLETED', ...mismatch });
  expect((await verify(record, { merchantRefundId: record._id })).status).toBe(502); expect((await Return.findById(record._id)).refundVerifiedAt).toBeUndefined();
});
test('verified PhonePe refund is idempotent and return receipt cannot fabricate completion', async () => {
  const { order } = await paidOrder(); const record = await approved(order);
  const received = await auth(request(app).put(`/api/returns/${record._id}/mark-received`), true).send({}); expect(received.body.data.status).toBe('approved');
  refundStatus.mockResolvedValue({ merchantRefundId: record._id, originalMerchantOrderId: order.paymentIntentId, amount: 10000, state: 'COMPLETED' });
  const first = await verify(record, { merchantRefundId: record._id }); const replay = await verify(record, { merchantRefundId: record._id });
  expect(first.body.data.status).toBe('completed'); expect(replay.body.data.refundVerifiedAt).toBe(first.body.data.refundVerifiedAt); expect(refundStatus).toHaveBeenCalledTimes(1);
});
test('manual refund requires exact amount and documentary evidence of completed original-method payment', async () => {
  const { order } = await paidOrder(); const record = await approved(order);
  const evidence = { transactionReference: randomUUID(), documentUrl: 'https://evidence.invalid/completed', note: 'Reconciled completed refund', amount: 100, originalPaymentMethod: true, completedAt: new Date().toISOString() };
  expect((await verify(record, { manualEvidence: { ...evidence, originalPaymentMethod: false } })).status).toBe(400);
  expect((await verify(record, { manualEvidence: { ...evidence, amount: 99 } })).status).toBe(400);
  const r = await verify(record, { manualEvidence: evidence }); expect(r.status).toBe(200); expect(r.body.data.refundEvidence.source).toBe('documented_manual'); expect(r.body.data.refundVerifiedAt).toBeTruthy();
  expect(refundStatus).not.toHaveBeenCalled();
});
test('unpaid orders cannot be marked paid or fulfilled by an admin status edit', async () => {
  const p = await product(); const r = await attempt([{ productId: String(p._id), quantity: 1 }]);
  for (const status of ['succeeded', 'shipped', 'delivered']) expect((await auth(request(app).patch(`/api/orders/admin/orders/${r.body.orderId}/status`), true).send({ status, occurredAt: new Date().toISOString() })).status).toBe(400);
  expect((await Order.findById(r.body.orderId)).status).toBe('created');
});
test('actual delivery is recorded per item and cannot be regressed by fulfillment edits', async () => {
  const { order } = await paidOrder({ delivered: false }); const url = `/api/orders/admin/orders/${order._id}/status`;
  expect((await auth(request(app).patch(url), true).send({ status: 'delivered' })).status).toBe(400);
  expect((await auth(request(app).patch(url), true).send({ status: 'shipped', occurredAt: new Date(order.createdAt - 1000).toISOString() })).status).toBe(400);
  const dispatched = new Date(Date.now() - 10000).toISOString(); const delivered = new Date(Date.now() - 1000).toISOString();
  expect((await auth(request(app).patch(url), true).send({ status: 'shipped', occurredAt: dispatched })).status).toBe(200);
  const result = await auth(request(app).patch(url), true).send({ status: 'delivered', occurredAt: delivered });
  expect(result.status).toBe(200); expect(result.body.items[0].deliveredAt).toBe(delivered);
  expect((await auth(request(app).patch(url), true).send({ status: 'shipped', occurredAt: dispatched })).status).toBe(400);
});

test('separate partial cancellations include shipping once when the final item is cancelled', async () => {
  const { order } = await paidOrder({ quantity: 2, delivered: false });
  const first = await submit(order, 'cancel'); const last = await submit(order, 'cancel');
  expect(first.body.data.approvedAmount).toBe(100); expect(last.body.data.approvedAmount).toBe(199);
  expect((await Order.findById(order._id)).claimedRefundPaise).toBe(29900);
});
test('documented statutory review may include shipping but cannot exceed the original payment', async () => {
  const { order } = await paidOrder(); const r = await submit(order, 'damaged');
  const url = `/api/returns/${r.body.data._id}/approve`;
  expect((await auth(request(app).put(url), true).send({ approvedAmount: 200, additionalRemedyConfirmed: true, adminNotes: 'Include shipping' })).status).toBe(400);
  const approved = await auth(request(app).put(url), true).send({ approvedAmount: 199, additionalRemedyConfirmed: true, adminNotes: 'Documented full statutory refund including shipping' });
  expect(approved.status).toBe(200); expect(approved.body.data.approvedAmount).toBe(199);
});

test('existing coupons discount product subtotal, never the fixed inclusive shipping charge', async () => {
  const code = `TEST${Date.now()}`;
  await Coupon.create({ code, type: 'percentage', value: 10, validFrom: new Date(Date.now() - 10000), validUntil: new Date(Date.now() + 86400000) });
  await TaxConfig.create({ enableTax: true, rates: [{ state: address.state, rate: 18 }] });
  const p = await product(); const items = [{ productId: String(p._id), quantity: 2 }];
  const r = await auth(request(app).post('/api/payments/quote')).send({ items, shippingAddress: address, couponCode: code });
  expect(r.body).toMatchObject({ subtotal: 200, discountAmount: 20, taxAmount: 32.4, shippingAmount: 99, totalAmount: 311.4 });
  const created = await attempt(items, { couponCode: code, quoteFingerprint: r.body.fingerprint });
  expect(created.status).toBe(200); expect(pay.mock.calls.at(-1)[0].amount).toBe(31140);
});
test('a completed manual refund reference cannot be applied to two partial requests', async () => {
  const { order } = await paidOrder({ quantity: 2 }); const a = await approved(order); const b = await approved(order);
  const evidence = { transactionReference: randomUUID(), documentUrl: 'https://evidence.invalid/completed', note: 'Documented completed refund', amount: 100, originalPaymentMethod: true, completedAt: new Date().toISOString() };
  expect((await verify(a, { manualEvidence: evidence })).status).toBe(200);
  expect((await verify(b, { manualEvidence: evidence })).status).toBe(409);
  expect((await Order.findById(order._id)).verifiedRefundPaise).toBe(10000);
  expect((await Return.findById(b._id)).refundVerifiedAt).toBeUndefined();
});
test('only administrators may create a new operational policy revision', async () => {
  const settings = { version: randomUUID(), operationalApproved: true, serviceablePincodes: ['560064'] };
  expect((await auth(request(app).post('/api/commerce-policy/versions')).send(settings)).status).toBe(403);
  expect((await auth(request(app).post('/api/commerce-policy/versions'), true).send(settings)).status).toBe(201);
  expect((await auth(request(app).post('/api/commerce-policy/versions'), true).send(settings)).status).toBe(400);
  const publicResult = await request(app).get('/api/commerce-policy'); expect(publicResult.body.serviceablePincodes).toBeUndefined();
});

test('an explicit zero approval is retained without a fabricated refund and can be resolved with notes', async () => {
  const { order } = await paidOrder(); const r = await submit(order);
  const approved = await auth(request(app).put(`/api/returns/${r.body.data._id}/approve`), true).send({ approvedAmount: 0, adminNotes: 'Reviewed request without a monetary remedy' });
  expect(approved.status).toBe(200); expect(approved.body.data.approvedAmount).toBe(0);
  expect((await Order.findById(order._id)).claimedRefundPaise).toBe(0);
  expect((await verify(approved.body.data, {})).status).toBe(400);
  const resolved = await auth(request(app).put(`/api/returns/${r.body.data._id}/resolve`), true).send({ resolution: 'Documented customer response; statutory remedies remain available' });
  expect(resolved.body.data.status).toBe('resolved'); expect(resolved.body.data.refundVerifiedAt).toBeUndefined();
});
