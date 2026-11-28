import request from 'supertest';
import { setupTestDB, teardownTestDB } from './setup.js';
import app from '../app.js';
import Product from '../models/Product.js';

let products;
let snapshot;
beforeAll(async () => {
  await setupTestDB();
  const base = { type: 'original-artwork', description: 'Isolated catalog fixture', category: 'Painting', imageUrl: 'https://fixture.invalid/art.jpg', price: 1000, stockQuantity: 1, style: 'Nature', colors: ['Blue'] };
  const original = { category: 'Original', size: 'A5', price: 1000, stockQuantity: 1 };
  const print = { category: 'Print on Demand', size: 'A4', price: 250, stockQuantity: 2 };
  const rows = [
    { title: 'Legacy original' },
    { title: 'Both formats', variants: [original, print] },
    { title: 'Print only', stockQuantity: 0, variants: [print, { ...print, size: 'A3', stockQuantity: 0 }] },
    { title: 'Original only stock', variants: [original, { ...print, stockQuantity: 0 }] },
    { title: 'Sold artwork', stockQuantity: 0, variants: [{ ...original, stockQuantity: 0 }, { ...print, stockQuantity: 0 }] },
    { title: 'Reserved original', variants: [original, print] },
    { title: 'Inactive artwork', isActive: false, variants: [original, print] },
    { title: 'Unapproved artwork', approvalStatus: 'pending', variants: [original, print] },
    { title: 'Standard merchandise', type: 'merchandise', category: 'Merchandise', stockQuantity: 4 },
    { title: 'Unused legacy print field', stockQuantity: 0, printPrice: 200 },
  ];
  products = await Product.create(rows.map((row) => ({ ...base, ...row })));
  await Product.updateOne({ _id: products[5]._id }, { $set: { inventoryStatus: 'reserved' } });
  snapshot = JSON.stringify(await Product.find().sort({ _id: 1 }).lean());
});
afterAll(async () => { await teardownTestDB(); });
const titles = (response) => response.body.data.map((product) => product.title).sort();
const catalog = (query = {}) => request(app).get('/api/products').query({ limit: 100, ...query });

test('original browsing uses actual Original variants or legacy original listings', async () => {
  const response = await catalog({ format: 'original' });
  expect(response.status).toBe(200);
  expect(titles(response)).toEqual(['Both formats', 'Legacy original', 'Original only stock', 'Reserved original', 'Sold artwork', 'Unused legacy print field'].sort());
});
test('print browsing uses actual print variants and keeps sold artworks viewable', async () => {
  const response = await catalog({ format: 'print' });
  expect(titles(response)).toEqual(['Both formats', 'Original only stock', 'Print only', 'Reserved original', 'Sold artwork'].sort());
  expect(response.body.pagination.total).toBe(5);
});
test('original stock filter excludes sold/reserved originals even when prints have stock', async () => {
  const response = await catalog({ format: 'original', inStock: 'true' });
  expect(titles(response)).toEqual(['Both formats', 'Legacy original', 'Original only stock'].sort());
});
test('print availability does not depend on the original stock or its reservation', async () => {
  const response = await catalog({ format: 'print', availability: 'available' });
  expect(titles(response)).toEqual(['Both formats', 'Print only', 'Reserved original'].sort());
});
test('unavailable print filter does not borrow stock from the original', async () => {
  const response = await catalog({ format: 'print', availability: 'sold-out' });
  expect(titles(response)).toEqual(['Original only stock', 'Sold artwork'].sort());
});
test('size and available stock must match the same print variant', async () => {
  const response = await catalog({ format: 'print', size: 'A3', inStock: 'true' });
  expect(titles(response)).toEqual([]);
  expect((await catalog({ format: 'print', size: 'A4', inStock: 'true' })).body.pagination.total).toBe(3);
});
test('format browsing preserves approval, activity, attributes, search and pagination', async () => {
  const response = await catalog({ format: 'print', style: 'Nature', color: 'Blue', q: 'formats', limit: 1, page: 1 });
  expect(titles(response)).toEqual(['Both formats']);
  expect(response.body.pagination).toEqual({ total: 1, page: 1, limit: 1, pages: 1 });
  expect(titles(await catalog({ format: 'print', category: 'Merchandise' }))).toEqual([]);
});
test('requests without format retain the existing catalog including merchandise', async () => {
  const response = await catalog();
  expect(response.body.pagination.total).toBe(8);
  expect(titles(response)).toContain('Standard merchandise');
  expect(titles(response)).toContain('Sold artwork');
});
test('format browsing retains listing-price filters and never mutates inventory or prices', async () => {
  expect(titles(await catalog({ format: 'print', maxPrice: 300 }))).toEqual([]);
  const response = await catalog({ format: 'print', minPrice: 900, sort: 'price_asc' });
  expect(response.body.pagination.total).toBe(5);
  expect(JSON.stringify(await Product.find().sort({ _id: 1 }).lean())).toBe(snapshot);
});

test('format search treats regular-expression characters as literal text', async () => {
  for (const q of ['[', '.*', 'art/work']) {
    const response = await catalog({ format: 'print', q });
    expect(response.status).toBe(200);
    expect(titles(response)).toEqual([]);
  }
});


test('original size filters cannot borrow a size from a print variant', async () => {
  expect(titles(await catalog({ format: 'original', size: 'A4', inStock: 'true' }))).toEqual([]);
  expect(titles(await catalog({ format: 'original', size: 'A5', inStock: 'true' }))).toEqual(['Both formats', 'Original only stock'].sort());
});
