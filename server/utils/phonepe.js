import { StandardCheckoutClient, Env, StandardCheckoutPayRequest } from '@phonepe-pg/pg-sdk-node';

let clientInstance = null;

export function setPhonePeClientForTests(client) {
  if (process.env.NODE_ENV !== 'test') throw new Error('Test-only PhonePe override');
  clientInstance = client;
}

function getClientInstance() {
  if (!clientInstance) {
    const clientId = process.env.PHONEPE_CLIENT_ID;
    const clientSecret = process.env.PHONEPE_CLIENT_SECRET;
    const clientVersion = Number((process.env.PHONEPE_CLIENT_VERSION || '').replace(/^v/, ''));
    if (!clientId || !clientSecret || !Number.isInteger(clientVersion) || clientVersion < 1) {
      throw new Error('PhonePe v2 credentials are not configured');
    }

    // Use PHONEPE_ENV to determine environment (default to SANDBOX if not explicitly set to PRODUCTION)
    const isProduction = process.env.PHONEPE_ENV === 'PRODUCTION';
    const env = isProduction ? Env.PRODUCTION : Env.SANDBOX;

    clientInstance = StandardCheckoutClient.getInstance(clientId, clientSecret, clientVersion, env);
  }
  return clientInstance;
}

export function isPhonePeConfigured() {
  return Boolean(
    process.env.PHONEPE_CLIENT_ID
    && process.env.PHONEPE_CLIENT_SECRET
    && process.env.PHONEPE_CLIENT_VERSION
  );
}

export async function createPhonePePaymentUrl(payload) {
  const client = getClientInstance();
  
  const request = StandardCheckoutPayRequest.builder()
    .merchantOrderId(payload.merchantOrderId)
    .amount(payload.amount) // In paisa (e.g., total * 100)
    .redirectUrl(payload.redirectUrl)
    .expireAfter(payload.expireAfter)
    .build();

  const response = await client.pay(request);
  return response;
}

export async function fetchPhonePeOrderStatus(merchantOrderId) {
  const client = getClientInstance();
  const response = await client.getOrderStatus(merchantOrderId);
  return response;
}

export function extractPhonePeRedirectUrl(payload) {
  return payload?.redirectUrl
    || payload?.paymentUrl
    || payload?.tokenUrl
    || payload?.data?.redirectUrl
    || payload?.data?.paymentUrl
    || payload?.data?.tokenUrl
    || payload?.data?.instrumentResponse?.redirectInfo?.url
    || payload?.instrumentResponse?.redirectInfo?.url
    || null;
}

export function extractPhonePeState(payload) {
  return String(
    payload?.state
    || payload?.status
    || payload?.paymentState
    || payload?.data?.state
    || payload?.data?.status
    || payload?.data?.paymentState
    || payload?.data?.orderStatus
    || ''
  ).toUpperCase();
}

export function mapPhonePeStateToOrderStatus(payload) {
  const state = extractPhonePeState(payload);

  if (['COMPLETED', 'SUCCESS', 'PAYMENT_SUCCESS', 'PAID'].includes(state)) {
    return 'succeeded';
  }

  if (['FAILED', 'PAYMENT_FAILED', 'PAYMENT_ERROR', 'CANCELLED', 'EXPIRED'].includes(state)) {
    return 'failed';
  }

  return 'created';
}

export function validatePhonePeCallback(body, headers) {
  const username = process.env.PHONEPE_CALLBACK_USERNAME;
  const password = process.env.PHONEPE_CALLBACK_PASSWORD;
  if (!username || !password) {
    const error = new Error('PhonePe callback credentials are not configured');
    error.statusCode = 503;
    throw error;
  }
  // Keep the original JSON string for the installed v2 SDK's authentication/parser.
  const responseBody = Buffer.isBuffer(body) ? body.toString('utf8') : body;
  if (typeof responseBody !== 'string' || !headers.authorization) {
    const error = new Error('Invalid PhonePe callback');
    error.statusCode = 400;
    throw error;
  }
  return getClientInstance().validateCallback(
    username, password, headers.authorization, responseBody,
  );
}

export async function fetchPhonePeRefundStatus(merchantRefundId) {
  return getClientInstance().getRefundStatus(merchantRefundId);
}
