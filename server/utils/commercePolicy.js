import CommercePolicy from '../models/CommercePolicy.js';
import { getVariantForOption, isOriginalOption } from './inventory.js';

export const POLICY_VERSION = 'artopus-india-2026-11-18';
export const SHIPPING_PAISE = 9900;
export const RETURN_DAYS = 7;
export const PAID_STATUSES = ['succeeded', 'shipped', 'delivered'];
export const money = (value) => Math.round(value * 100) / 100;

export function policyError(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

export async function getCommercePolicy() {
  const saved = await CommercePolicy.findOne().sort({ createdAt: -1, _id: -1 }).lean();
  const settings = saved || new CommercePolicy({ version: POLICY_VERSION }).toObject();
  return {
    ...settings, version: settings.version, country: 'IN', shippingCharge: 99,
    shippingTaxTreatment: 'inclusive', returnCalendarDays: RETURN_DAYS,
    discretionaryReverseShipping: 'customer', statutoryReverseShipping: 'artopus',
    statutoryRightsPreserved: true,
  };
}

export function purchasedOptionPolicy(product, buyerOption) {
  const variant = getVariantForOption(product, buyerOption);
  const isCustom = Boolean(product.isCustom || product.isPersonalized || variant?.isCustom || variant?.isPersonalized);
  const isPrint = buyerOption === 'print' || buyerOption?.startsWith('print-');
  const kind = isCustom ? 'custom' : isPrint ? 'print'
    : product.type === 'original-artwork' && isOriginalOption(buyerOption) ? 'original'
      : product.type === 'merchandise' ? 'merchandise' : 'other-artwork';
  return {
    kind, isCustom, discretionaryEligible: !isCustom && ['print', 'merchandise'].includes(kind),
    customTimeline: variant?.customTimeline || product.customTimeline || '',
    statutoryRightsPreserved: true,
  };
}

export function validateShippingAddress(address) {
  if (!address || !['india', 'in', 'ind'].includes(String(address.country).trim().toLowerCase())) {
    throw policyError('Shipping is available within India only.');
  }
  if (!/^[1-9]\d{5}$/.test(String(address.zip).trim())) throw policyError('Enter a valid six-digit Indian PIN code.');
}

// Calendar-day boundary in India's civil timezone, inclusive through the seventh day.
export function returnDeadline(deliveredAt, days = RETURN_DAYS) {
  const indiaOffset = 330 * 60 * 1000;
  const local = new Date(new Date(deliveredAt).getTime() + indiaOffset);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + days + 1) - indiaOffset - 1);
}

export function discretionaryEligibility(order, item, now = new Date()) {
  if (!PAID_STATUSES.includes(order.status)) return { eligible: false, reason: 'Payment must be verified.' };
  if (!order.policySnapshot || !item.purchasePolicy) return { eligible: false, manualReview: true, reason: 'Historical terms require manual review.' };
  if (!item.purchasePolicy.discretionaryEligible) return { eligible: false, reason: 'This purchased option is excluded from discretionary returns.' };
  const deliveredAt = item.deliveredAt || (order.status === 'delivered' ? order.deliveredAt : null);
  if (!deliveredAt) return { eligible: false, reason: 'Actual delivery has not yet been recorded.' };
  const deadline = returnDeadline(deliveredAt, order.policySnapshot.returnCalendarDays);
  return { eligible: now <= deadline, deadline, reason: now <= deadline ? '' : 'The seven-calendar-day discretionary return window has ended.' };
}
