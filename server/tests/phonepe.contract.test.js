import { createHash } from 'node:crypto';
import { jest } from '@jest/globals';
import { Env, StandardCheckoutClient } from '@phonepe-pg/pg-sdk-node';
import {
  createPhonePePaymentUrl, setPhonePeClientForTests, validatePhonePeCallback,
} from '../utils/phonepe.js';

// No HTTP is used: the real SDK validates callbacks; pay() is always mocked.
const client = new StandardCheckoutClient('test-client', 'test-secret', 1, Env.SANDBOX, false);
const username = 'test-callback-user';
const password = 'test-callback-password';
const authorization = createHash('sha256').update(`${username}:${password}`).digest('hex');

beforeEach(() => {
  process.env.PHONEPE_CALLBACK_USERNAME = username;
  process.env.PHONEPE_CALLBACK_PASSWORD = password;
  setPhonePeClientForTests(client);
});

afterEach(() => jest.restoreAllMocks());

test('installed SDK authenticates the untouched v2 JSON body', () => {
  const payload = { merchantOrderId: 'test-order', amount: 1234, state: 'COMPLETED' };
  const body = Buffer.from(JSON.stringify({ event: 'checkout.order.completed', payload }, null, 2));
  const result = validatePhonePeCallback(body, { authorization });
  expect(result.payload).toEqual(payload);
  expect(result.event).toBe('checkout.order.completed');
});

test.each(['', 'incorrect', authorization.toUpperCase()])('rejects invalid authorization %s', (header) => {
  expect(() => validatePhonePeCallback('{}', { authorization: header })).toThrow();
});

test('rejects a legacy base64/x-verify callback without v2 authorization', () => {
  expect(() => validatePhonePeCallback(
    JSON.stringify({ response: 'e30=' }), { 'x-verify': 'legacy-signature' },
  )).toThrow();
});

test('callback authentication is required even in test mode', () => {
  delete process.env.PHONEPE_CALLBACK_PASSWORD;
  expect(() => validatePhonePeCallback('{}', { authorization })).toThrow('credentials');
});

test('SDK payment request preserves amount, redirect, and reservation expiry', async () => {
  const pay = jest.spyOn(client, 'pay').mockResolvedValue({ redirectUrl: 'https://gateway.invalid/pay' });
  await createPhonePePaymentUrl({
    merchantOrderId: 'test-order', amount: 1234, redirectUrl: 'https://shop.invalid/return', expireAfter: 1200,
  });
  expect(pay).toHaveBeenCalledTimes(1);
  expect(pay.mock.calls[0][0]).toMatchObject({
    merchantOrderId: 'test-order', amount: 1234, expireAfter: 1200,
    paymentFlow: { merchantUrls: { redirectUrl: 'https://shop.invalid/return' } },
  });
});
