import request from 'supertest';
import { setupTestDB, teardownTestDB, createAdminAndGetToken } from './setup.js';
import app from '../app.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import { setStripeForTests } from '../routes/payments.js';

beforeAll(async () => {
  await setupTestDB();
  setStripeForTests({
    paymentIntents: { create: async () => ({ id: `pi_test_${Date.now()}_${Math.random()}`, client_secret: 'cs_test' }) },
    webhooks: { constructEvent: (body) => JSON.parse(body) },
  });
});
afterAll(async () => await teardownTestDB());

async function createOriginal(title) {
  const adminToken = await createAdminAndGetToken();
  const response = await request(app).post('/api/products')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ type: 'original-artwork', title, description: 'Unique', price: 200, category: 'Painting', stockQuantity: 1, imageUrl: 'http://x.jpg' });
  expect(response.status).toBe(201);
  return response.body;
}

async function createBuyer(email) {
  const response = await request(app).post('/api/auth/register')
    .send({ name: 'Buyer', email, password: 'password123' });
  return response.body.token;
}

function checkout(token, productId) {
  return request(app).post('/api/payments/create-intent')
    .set('Authorization', `Bearer ${token}`)
    .send({ items: [{ productId, quantity: 1 }], shippingAddress: { street: 'A', city: 'B', state: 'C', zip: '560064', country: 'India' } });
}

function successWebhook(order) {
  return request(app).post('/api/payments/webhook')
    .set('Content-Type', 'application/json')
    .send(JSON.stringify({ type: 'payment_intent.succeeded', data: { object: { id: order.paymentIntentId, currency: 'inr', amount_received: Math.round(order.totalAmount * 100) } } }));
}

test('only one simultaneous buyer reserves an original', async () => {
  const product = await createOriginal('Concurrent Original');
  const [tokenA, tokenB] = await Promise.all([
    createBuyer(`original-a-${Date.now()}@test.com`),
    createBuyer(`original-b-${Date.now()}@test.com`),
  ]);

  const [buyerA, buyerB] = await Promise.all([checkout(tokenA, product._id), checkout(tokenB, product._id)]);

  expect([buyerA.status, buyerB.status].sort()).toEqual([200, 409]);
  const reserved = await Product.findById(product._id);
  expect(reserved.inventoryStatus).toBe('reserved');
  expect(reserved.reservedBy).toBeDefined();
});

test('an expired reservation can be claimed by another buyer', async () => {
  const product = await createOriginal('Expiring Original');
  const tokenA = await createBuyer(`expiry-a-${Date.now()}@test.com`);
  const tokenB = await createBuyer(`expiry-b-${Date.now()}@test.com`);
  const first = await checkout(tokenA, product._id);
  expect(first.status).toBe(200);

  await Product.updateOne({ _id: product._id }, { $set: { reservationExpiresAt: new Date(Date.now() - 1000) } });
  const second = await checkout(tokenB, product._id);
  expect(second.status).toBe(200);
  const updated = await Product.findById(product._id);
  expect(updated.reservedBy.toString()).toBe(second.body.orderId.toString());
});

test('failed payment releases only the owning reservation', async () => {
  const product = await createOriginal('Failed Original');
  const tokenA = await createBuyer(`failed-a-${Date.now()}@test.com`);
  const tokenB = await createBuyer(`failed-b-${Date.now()}@test.com`);
  const first = await checkout(tokenA, product._id);
  const order = await Order.findById(first.body.orderId);
  const response = await request(app).post('/api/payments/webhook')
    .set('Content-Type', 'application/json')
    .send(JSON.stringify({ type: 'payment_intent.payment_failed', data: { object: { id: order.paymentIntentId } } }));
  expect(response.status).toBe(200);
  expect((await Product.findById(product._id)).inventoryStatus).toBe('available');
  expect((await checkout(tokenB, product._id)).status).toBe(200);
});

test('successful payment sells the reserved original and repeated webhook is harmless', async () => {
  const product = await createOriginal('Sold Original');
  const token = await createBuyer(`sold-${Date.now()}@test.com`);
  const checkoutResponse = await checkout(token, product._id);
  const order = await Order.findById(checkoutResponse.body.orderId);

  expect((await successWebhook(order)).status).toBe(200);
  expect((await successWebhook(order)).status).toBe(200);
  const updatedProduct = await Product.findById(product._id);
  const updatedOrder = await Order.findById(order._id);
  expect(updatedProduct.inventoryStatus).toBe('sold');
  expect(updatedProduct.stockQuantity).toBe(0);
  expect(updatedOrder.status).toBe('succeeded');
});

test('an expired reservation does not block concurrent takeover', async () => {
  const product = await createOriginal('Concurrent Expiry Original');
  const tokenA = await createBuyer(`concurrent-expiry-a-${Date.now()}@test.com`);
  const tokenB = await createBuyer(`concurrent-expiry-b-${Date.now()}@test.com`);
  expect((await checkout(tokenA, product._id)).status).toBe(200);
  await Product.updateOne({ _id: product._id }, { $set: { reservationExpiresAt: new Date(Date.now() - 1000) } });

  const [a, b] = await Promise.all([checkout(tokenA, product._id), checkout(tokenB, product._id)]);
  expect([a.status, b.status].sort()).toEqual([200, 409]);
});
