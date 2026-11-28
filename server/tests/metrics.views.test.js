import { jest } from '@jest/globals';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import app from '../app.js';
import { setupTestDB, teardownTestDB } from './setup.js';
import Product from '../models/Product.js';
import PageView from '../models/PageView.js';
import User from '../models/User.js';

const now = new Date('2026-11-28T12:00:00Z');
const day = 86400000;
let adminToken;
let customerToken;
let products;
const metrics = (token = adminToken) => request(app).get('/api/metrics').set('Authorization', `Bearer ${token}`);

beforeAll(async () => {
  await setupTestDB();
  const users = await User.create([
    { name: 'Admin', email: 'views-admin@test.invalid', password: 'test-only', role: 'admin' },
    { name: 'Buyer', email: 'views-buyer@test.invalid', password: 'test-only', role: 'customer' },
  ]);
  [adminToken, customerToken] = users.map((user) => jwt.sign({ id: user._id.toString() }, process.env.JWT_SECRET));
  products = await Product.create(Array.from({ length: 7 }, (_, i) => ({
    title: `Artwork ${i}`, type: 'original-artwork', category: 'Painting', description: 'Isolated view statistics fixture',
    imageUrl: 'https://fixture.invalid/art.jpg', price: 1000, stockQuantity: 1,
  })));
  jest.spyOn(Date, 'now').mockReturnValue(now.getTime());
});
beforeEach(async () => { await PageView.deleteMany({}); });
afterAll(async () => { jest.restoreAllMocks(); await teardownTestDB(); });

test('view metrics require an authenticated admin', async () => {
  expect((await request(app).get('/api/metrics')).status).toBe(401);
  expect((await metrics('invalid-token')).status).toBe(401);
  expect((await metrics(customerToken)).status).toBe(403);
  expect((await metrics()).status).toBe(200);
});

test('no recorded views returns genuine zeros and empty product rankings', async () => {
  const response = await metrics();
  expect(response.status).toBe(200);
  expect(response.body.artworkViewStats).toEqual({ total: 0, today: 0, last7Days: 0, last30Days: 0 });
  expect(response.body.productViews).toEqual([]);
  expect(response.body.topViewedProducts).toEqual([]);
});

test('today starts at midnight IST and rolling periods include their exact lower boundary', async () => {
  const times = [
    '2026-11-27T18:30:00Z', '2026-11-27T18:29:59.999Z',
    new Date(now.getTime() - 7 * day), new Date(now.getTime() - 7 * day - 1),
    new Date(now.getTime() - 30 * day), new Date(now.getTime() - 30 * day - 1),
  ];
  await PageView.collection.insertMany(times.map((createdAt) => ({ page: 'product-details', product: products[0]._id, createdAt: new Date(createdAt) })));
  const response = await metrics();
  expect(response.body.artworkViewStats).toEqual({ total: 6, today: 1, last7Days: 3, last30Days: 5 });
});

test('artwork statistics exclude non-product pages while preserving the existing page total', async () => {
  await PageView.create([{ page: 'home' }, { page: 'shop', product: null }]);
  const response = await metrics();
  expect(response.body.pageViews).toBe(2);
  expect(response.body.artworkViewStats.total).toBe(0);
  expect(response.body.productViews).toEqual([]);
});

test('guest and signed-in repeat views are counted without changing prices or stock', async () => {
  const snapshot = JSON.stringify(await Product.find().sort({ _id: 1 }).lean());
  for (const token of [null, customerToken, customerToken]) {
    const view = request(app).post('/api/page-views').send({ page: 'product-details', productId: products[0]._id });
    if (token) view.set('Authorization', `Bearer ${token}`);
    expect((await view).status).toBe(201);
  }
  const response = await metrics();
  expect(response.body.pageViews).toBe(3);
  expect(response.body.artworkViewStats.total).toBe(3);
  expect(response.body.productViews).toEqual([{ _id: products[0].id, title: products[0].title, views: 3 }]);
  expect(JSON.stringify(await Product.find().sort({ _id: 1 }).lean())).toBe(snapshot);
  expect(await PageView.countDocuments()).toBe(3);
});

test('inventory view counts include products outside the top five and rankings stay limited to five', async () => {
  await PageView.collection.insertMany(products.flatMap((product, i) => Array.from({ length: i + 1 }, () => ({ page: 'product-details', product: product._id, createdAt: now }))));
  const response = await metrics();
  expect(response.body.productViews).toHaveLength(7);
  expect(response.body.productViews.map(({ views }) => views)).toEqual([7, 6, 5, 4, 3, 2, 1]);
  expect(response.body.topViewedProducts).toEqual(response.body.productViews.slice(0, 5));
  expect(response.body.artworkViewStats.total).toBe(28);
});

test('historical views remain in totals when a product no longer exists', async () => {
  await PageView.create({ page: 'product-details', product: new mongoose.Types.ObjectId() });
  const response = await metrics();
  expect(response.body.artworkViewStats.total).toBe(1);
  expect(response.body.productViews).toEqual([]);
  expect(response.body.topViewedProducts).toEqual([]);
});
