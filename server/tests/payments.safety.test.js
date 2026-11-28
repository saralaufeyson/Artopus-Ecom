import { createHash } from 'node:crypto';
import { jest } from '@jest/globals';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { Env, StandardCheckoutClient } from '@phonepe-pg/pg-sdk-node';
import app from '../app.js';
import { setupTestDB, teardownTestDB } from './setup.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import { setStripeForTests } from '../routes/payments.js';
import { setPhonePeClientForTests } from '../utils/phonepe.js';
import { emailService } from '../utils/emailService.js';

const client = new StandardCheckoutClient('test-client', 'test-secret', 1, Env.SANDBOX, false);
const username = 'test-webhook-user';
const password = 'test-webhook-password';
const authorization = createHash('sha256').update(`${username}:${password}`).digest('hex');
const shippingAddress = { street: 'Test street', city: 'Test city', state: 'Test state', zip: '100001', country: 'India' };
let token;
let pay;
let getStatus;
let fixtureNumber = 0;

beforeAll(async () => {
  await setupTestDB({ replicaSet: true });
  const user = await User.create({ name: 'Payment test buyer', email: 'payment-safety@test.invalid', password: 'unused-test-hash', isVerified: true });
  token = jwt.sign({ id: user._id }, process.env.JWT_SECRET);
});

beforeEach(() => {
  Object.assign(process.env, {
    NODE_ENV: 'test', ENABLE_MOCK_PAYMENTS: 'false',
    PHONEPE_CLIENT_ID: 'test-client', PHONEPE_CLIENT_SECRET: 'test-secret', PHONEPE_CLIENT_VERSION: '1',
    PHONEPE_CALLBACK_USERNAME: username, PHONEPE_CALLBACK_PASSWORD: password,
  });
  setStripeForTests(null);
  setPhonePeClientForTests(client);
  pay = jest.spyOn(client, 'pay').mockResolvedValue({ redirectUrl: 'https://gateway.invalid/pay' });
  getStatus = jest.spyOn(client, 'getOrderStatus').mockRejectedValue(new Error('No mocked status response'));
  jest.spyOn(emailService, 'sendOrderCreatedEmail').mockResolvedValue(undefined);
  jest.spyOn(emailService, 'sendNewOrderNotificationEmail').mockResolvedValue(undefined);
  jest.spyOn(emailService, 'sendOrderConfirmationEmail').mockResolvedValue(undefined);
});

afterEach(() => {
  process.env.NODE_ENV = 'test';
  jest.restoreAllMocks();
});

afterAll(async () => {
  // Let already-dispatched creation notifications finish before closing the isolated database.
  await new Promise((resolve) => setTimeout(resolve, 100));
  await teardownTestDB();
});

async function createProduct(type = 'merchandise') {
  fixtureNumber += 1;
  return Product.create({
    type, title: `Payment safety ${fixtureNumber}`, description: 'Isolated test fixture',
    price: 12.34, category: 'Test', stockQuantity: type === 'original-artwork' ? 1 : 5,
    imageUrl: 'https://images.invalid/art.jpg',
  });
}

function checkout(product) {
  return request(app).post('/api/payments/create-intent')
    .set('Authorization', `Bearer ${token}`)
    .send({ items: [{ productId: String(product._id), quantity: 1 }], shippingAddress });
}

async function createAttempt(type = 'merchandise') {
  const product = await createProduct(type);
  const response = await checkout(product);
  expect(response.status).toBe(200);
  const order = await Order.findById(response.body.orderId);
  expect(order.paymentProvider).toBe('phonepe');
  expect(pay.mock.calls.at(-1)[0].amount).toBe(Math.round(order.totalAmount * 100));
  return { product, order };
}

function callback(order, { state = 'COMPLETED', event = 'checkout.order.completed', ...overrides } = {}) {
  return {
    event,
    payload: { merchantOrderId: order.paymentIntentId, amount: Math.round(order.totalAmount * 100), state, ...overrides },
  };
}

function postCallback(body, header = authorization) {
  return request(app).post('/api/payments/phonepe/webhook')
    .set('Authorization', header).set('Content-Type', 'application/json')
    .send(typeof body === 'string' ? body : JSON.stringify(body));
}

async function expectUnpaidAndUnchanged(order, product) {
  expect((await Order.findById(order._id)).status).toBe('created');
  const updated = await Product.findById(product._id);
  expect(updated.stockQuantity).toBe(product.stockQuantity);
  if (product.type === 'original-artwork') {
    expect(updated.inventoryStatus).toBe('reserved');
    expect(String(updated.reservedBy)).toBe(String(order._id));
  }
}

test.each(['test', 'development', 'staging', 'production'])('unconfigured gateway fails closed in %s', async (environment) => {
  const product = await createProduct();
  const before = await Order.countDocuments();
  process.env.PHONEPE_CLIENT_ID = '';
  process.env.NODE_ENV = environment;
  const response = await checkout(product);
  expect(response.status).toBe(503);
  expect(await Order.countDocuments()).toBe(before);
  expect((await Product.findById(product._id)).stockQuantity).toBe(5);
  expect(pay).not.toHaveBeenCalled();
});

test.each(['staging', 'production', ''])('mock opt-in cannot bypass a real gateway in %s', async (environment) => {
  const product = await createProduct();
  process.env.PHONEPE_CLIENT_ID = '';
  process.env.ENABLE_MOCK_PAYMENTS = 'true';
  process.env.NODE_ENV = environment;
  expect((await checkout(product)).status).toBe(503);
  expect((await Product.findById(product._id)).stockQuantity).toBe(5);
});

test('mock fulfillment requires explicit test opt-in', async () => {
  const product = await createProduct();
  process.env.PHONEPE_CLIENT_ID = '';
  process.env.ENABLE_MOCK_PAYMENTS = 'true';
  const response = await checkout(product);
  expect(response.status).toBe(200);
  expect(response.body.provider).toBe('mock');
  expect((await Order.findById(response.body.orderId)).status).toBe('succeeded');
  expect((await Product.findById(product._id)).stockQuantity).toBe(4);
});

test.each(['throw', 'missing URL'])('PhonePe initiation %s cannot pay an order or consume original stock', async (failure) => {
  const product = await createProduct('original-artwork');
  const before = await Order.countDocuments();
  if (failure === 'throw') pay.mockRejectedValueOnce(new Error('Gateway unavailable'));
  else pay.mockResolvedValueOnce({});
  process.env.ENABLE_MOCK_PAYMENTS = 'true';
  expect((await checkout(product)).status).toBe(502);
  expect(await Order.countDocuments()).toBe(before);
  const updated = await Product.findById(product._id);
  expect(updated.stockQuantity).toBe(1);
  expect(updated.inventoryStatus).toBe('available');
  expect(updated.reservedBy).toBeUndefined();
});

test('Stripe initiation errors never fall through to an enabled mock', async () => {
  process.env.PHONEPE_CLIENT_ID = '';
  process.env.ENABLE_MOCK_PAYMENTS = 'true';
  const create = jest.fn().mockRejectedValue(new Error('Stripe unavailable'));
  setStripeForTests({ paymentIntents: { create } });
  const product = await createProduct('original-artwork');
  const before = await Order.countDocuments();
  expect((await checkout(product)).status).toBe(502);
  expect(await Order.countDocuments()).toBe(before);
  expect((await Product.findById(product._id)).inventoryStatus).toBe('available');
});

test.each(['missing', 'wrong', 'legacy', 'malformed', 'credentials'])('invalid callback (%s) has no side effects', async (failure) => {
  const { order, product } = await createAttempt('original-artwork');
  let body = callback(order);
  let header = authorization;
  if (failure === 'missing') header = '';
  if (failure === 'wrong') header = 'invalid';
  if (failure === 'legacy') body = { response: Buffer.from('{}').toString('base64') };
  if (failure === 'malformed') body = '{broken-json';
  if (failure === 'credentials') delete process.env.PHONEPE_CALLBACK_PASSWORD;
  const response = await postCallback(body, header);
  expect(response.status).toBe(failure === 'credentials' ? 503 : 400);
  await expectUnpaidAndUnchanged(order, product);
});

test.each([undefined, null, '1234', -1, 0, 1233, 1235, 1234.5])('incorrect callback amount %s cannot mark paid', async (amount) => {
  const { order, product } = await createAttempt('original-artwork');
  expect((await postCallback(callback(order, { amount }))).status).toBe(400);
  await expectUnpaidAndUnchanged(order, product);
});

test('conflicting event/state and missing merchant ID are rejected', async () => {
  const { order, product } = await createAttempt();
  expect((await postCallback(callback(order, { state: 'FAILED' }))).status).toBe(400);
  expect((await postCallback(callback(order, { merchantOrderId: undefined }))).status).toBe(400);
  await expectUnpaidAndUnchanged(order, product);
});

test('refund and attempt-failed events do not mutate the checkout order', async () => {
  const { order, product } = await createAttempt();
  for (const event of ['pg.refund.completed', 'checkout.transaction.attempt.failed']) {
    const response = await postCallback(callback(order, { event, state: 'FAILED' }));
    expect(response.status).toBe(200);
    expect(response.body.ignored).toBe(true);
  }
  await expectUnpaidAndUnchanged(order, product);
});

test('PhonePe callbacks cannot process an order belonging to another provider', async () => {
  const { order, product } = await createAttempt();
  await Order.updateOne({ _id: order._id }, { $set: { paymentProvider: 'stripe' } });
  expect((await postCallback(callback(order))).status).toBe(404);
  await expectUnpaidAndUnchanged(order, product);
});

test.each(['PG_ORDER_COMPLETED', 'CHECKOUT_ORDER_COMPLETED'])('supports SDK type %s without a legacy authentication bypass', async (type) => {
  const { order, product } = await createAttempt();
  const body = callback(order);
  delete body.event;
  body.type = type;
  expect((await postCallback(body)).status).toBe(200);
  expect((await Order.findById(order._id)).status).toBe('succeeded');
  expect((await Product.findById(product._id)).stockQuantity).toBe(4);
});

test('simultaneous duplicate callbacks decrement inventory and confirm exactly once', async () => {
  const { order, product } = await createAttempt();
  const responses = await Promise.all([postCallback(callback(order)), postCallback(callback(order))]);
  expect(responses.map((response) => response.status)).toEqual([200, 200]);
  expect((await postCallback(callback(order))).status).toBe(200);
  const updated = await Order.findById(order._id);
  expect(updated.status).toBe('succeeded');
  expect(updated.statusHistory.filter((entry) => entry.status === 'succeeded')).toHaveLength(1);
  expect((await Product.findById(product._id)).stockQuantity).toBe(4);
  expect(emailService.sendOrderConfirmationEmail).toHaveBeenCalledTimes(1);
});

test.each(['succeeded', 'shipped', 'delivered'])('stale failure/success callbacks cannot regress %s or fulfill twice', async (status) => {
  const { order, product } = await createAttempt();
  expect((await postCallback(callback(order))).status).toBe(200);
  await Order.updateOne({ _id: order._id }, { $set: { status } });
  expect((await postCallback(callback(order, { event: 'checkout.order.failed', state: 'FAILED' }))).status).toBe(200);
  expect((await postCallback(callback(order))).status).toBe(200);
  expect((await Order.findById(order._id)).status).toBe(status);
  expect((await Product.findById(product._id)).stockQuantity).toBe(4);
});

test.each(['FAILED', 'CANCELLED', 'EXPIRED'])('%s keeps the order and releases only its original reservation', async (state) => {
  const { order, product } = await createAttempt('original-artwork');
  expect((await postCallback(callback(order, { event: 'checkout.order.failed', state }))).status).toBe(200);
  expect((await Order.findById(order._id)).status).toBe('failed');
  const updated = await Product.findById(product._id);
  expect(updated.stockQuantity).toBe(1);
  expect(updated.inventoryStatus).toBe('available');
});

test('a stale failure cannot release a newer buyer reservation', async () => {
  const { order, product } = await createAttempt('original-artwork');
  const newerOrder = await Order.create({
    customer: order.customer, items: order.items, subtotal: order.subtotal, totalAmount: order.totalAmount,
    paymentIntentId: 'newer-attempt', paymentProvider: 'phonepe', shippingAddress,
  });
  await Product.updateOne({ _id: product._id }, { $set: { reservedBy: newerOrder._id } });
  expect((await postCallback(callback(order, { event: 'checkout.order.failed', state: 'FAILED' }))).status).toBe(200);
  expect(String((await Product.findById(product._id)).reservedBy)).toBe(String(newerOrder._id));
});

test('status synchronization rejects incorrect amounts and preserves ownership checks', async () => {
  const { order, product } = await createAttempt();
  getStatus.mockResolvedValue({ state: 'COMPLETED', amount: 1233, merchantOrderId: order.paymentIntentId });
  expect((await request(app).get(`/api/payments/phonepe/status/${order._id}`)).status).toBe(401);
  const stranger = await User.create({ name: 'Other buyer', email: 'other-payment@test.invalid', password: 'unused', isVerified: true });
  const strangerToken = jwt.sign({ id: stranger._id }, process.env.JWT_SECRET);
  expect((await request(app).get(`/api/payments/phonepe/status/${order._id}`).set('Authorization', `Bearer ${strangerToken}`)).status).toBe(404);
  expect((await request(app).get(`/api/payments/phonepe/status/${order._id}`).set('Authorization', `Bearer ${token}`)).status).toBe(502);
  await expectUnpaidAndUnchanged(order, product);
});

test('status transport errors keep an unpaid order and its inventory intact', async () => {
  const { order, product } = await createAttempt('original-artwork');
  const response = await request(app).get(`/api/payments/phonepe/status/${order._id}`).set('Authorization', `Bearer ${token}`);
  expect(response.status).toBe(200);
  expect(response.body.providerStatus).toBe('unknown');
  await expectUnpaidAndUnchanged(order, product);
});

test('concurrent status success and webhook success fulfill once', async () => {
  const { order, product } = await createAttempt();
  getStatus.mockResolvedValue({ state: 'COMPLETED', amount: Math.round(order.totalAmount * 100), merchantOrderId: order.paymentIntentId });
  const responses = await Promise.all([
    postCallback(callback(order)),
    request(app).get(`/api/payments/phonepe/status/${order._id}`).set('Authorization', `Bearer ${token}`),
  ]);
  expect(responses.map((response) => response.status)).toEqual([200, 200]);
  expect((await Order.findById(order._id)).status).toBe('succeeded');
  expect((await Product.findById(product._id)).stockQuantity).toBe(4);
});

test.each(['succeeded', 'shipped', 'delivered'])('status polling cannot regress an already %s order', async (status) => {
  const { order, product } = await createAttempt();
  expect((await postCallback(callback(order))).status).toBe(200);
  await Order.updateOne({ _id: order._id }, { $set: { status } });
  getStatus.mockResolvedValue({ state: 'FAILED', amount: Math.round(order.totalAmount * 100) });
  const response = await request(app).get(`/api/payments/phonepe/status/${order._id}`).set('Authorization', `Bearer ${token}`);
  expect(response.status).toBe(200);
  expect(response.body.order.status).toBe(status);
  expect(response.body.providerStatus).toBe('succeeded');
  expect(getStatus).not.toHaveBeenCalled();
  expect((await Product.findById(product._id)).stockQuantity).toBe(4);
});

test('failed status polling retains payment reference and releases the original', async () => {
  const { order, product } = await createAttempt('original-artwork');
  getStatus.mockResolvedValue({ state: 'FAILED', amount: Math.round(order.totalAmount * 100) });
  const response = await request(app).get(`/api/payments/phonepe/status/${order._id}`).set('Authorization', `Bearer ${token}`);
  expect(response.status).toBe(200);
  expect(response.body.order.status).toBe('failed');
  expect((await Order.findById(order._id)).paymentIntentId).toBe(order.paymentIntentId);
  expect((await Product.findById(product._id)).inventoryStatus).toBe('available');
});

test('database errors never trigger nontransactional fulfillment and can be retried', async () => {
  const { order, product } = await createAttempt();
  const startSession = jest.spyOn(mongoose, 'startSession').mockRejectedValueOnce(new Error('Database unavailable'));
  expect((await postCallback(callback(order))).status).toBe(500);
  await expectUnpaidAndUnchanged(order, product);
  expect((await Order.findById(order._id).select('+paymentProcessing')).paymentProcessing).toBe(false);
  startSession.mockRestore();
  expect((await postCallback(callback(order))).status).toBe(200);
  expect((await Product.findById(product._id)).stockQuantity).toBe(4);
});

test('an uncertain commit response cannot double-decrement stock on callback retry', async () => {
  const { order, product } = await createAttempt();
  const realStartSession = mongoose.startSession.bind(mongoose);
  jest.spyOn(mongoose, 'startSession').mockImplementationOnce(async () => {
    const session = await realStartSession();
    const commit = session.commitTransaction.bind(session);
    jest.spyOn(session, 'commitTransaction').mockImplementationOnce(async () => {
      await commit();
      throw new Error('Unknown transaction commit result');
    });
    return session;
  });
  expect((await postCallback(callback(order))).status).toBe(500);
  expect((await Order.findById(order._id)).status).toBe('succeeded');
  expect((await postCallback(callback(order))).status).toBe(200);
  expect((await Product.findById(product._id)).stockQuantity).toBe(4);
});

test.each([
  { amount_received: undefined, currency: 'inr' },
  { amount_received: 1233, currency: 'inr' },
  { amount_received: 1234, currency: 'usd' },
])('Stripe rejects incorrect amount/currency %j', async (details) => {
  process.env.PHONEPE_CLIENT_ID = '';
  setStripeForTests({
    paymentIntents: { create: jest.fn().mockResolvedValue({ id: `pi_test_${fixtureNumber}`, client_secret: 'cs_test' }) },
    webhooks: { constructEvent: (body) => JSON.parse(body) },
  });
  const product = await createProduct();
  const response = await checkout(product);
  expect(response.status).toBe(200);
  const order = await Order.findById(response.body.orderId);
  const webhook = await request(app).post('/api/payments/webhook')
    .set('Content-Type', 'application/json')
    .send(JSON.stringify({ type: 'payment_intent.succeeded', data: { object: { id: order.paymentIntentId, ...details } } }));
  expect(webhook.status).toBe(400);
  await expectUnpaidAndUnchanged(order, product);
});

test('a status request already in flight cannot turn a paid order into a failed response', async () => {
  const { order, product } = await createAttempt();
  let resolveStatus;
  let signalStatusRequested;
  const statusRequested = new Promise((resolve) => { signalStatusRequested = resolve; });
  getStatus.mockImplementationOnce(() => {
    signalStatusRequested();
    return new Promise((resolve) => { resolveStatus = resolve; });
  });
  const responsePromise = request(app).get(`/api/payments/phonepe/status/${order._id}`)
    .set('Authorization', `Bearer ${token}`).then((response) => response);
  await statusRequested;
  expect((await postCallback(callback(order))).status).toBe(200);
  resolveStatus({ state: 'FAILED', amount: Math.round(order.totalAmount * 100) });
  const response = await responsePromise;
  expect(response.body.providerStatus).toBe('succeeded');
  expect(response.body.order.status).toBe('succeeded');
  expect((await Product.findById(product._id)).stockQuantity).toBe(4);
});
