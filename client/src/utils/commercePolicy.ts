import { useEffect, useState } from 'react';
import axios from 'axios';
export function commerceError(error: unknown, fallback: string) {
  return axios.isAxiosError<{ message?: string }>(error) ? error.response?.data?.message || fallback : fallback;
}


export interface CommercePolicy {
  version: string; operationalApproved: boolean;
  processingMinDays: number; processingMaxDays: number;
  deliveryMinDays: number; deliveryMaxDays: number;
  refundInitiationBusinessDays: number; grievanceAcknowledgementHours: number;
  grievanceResolutionMonths: number;
}
export function useCommercePolicy() {
  const [policy, setPolicy] = useState<CommercePolicy | null>(null);
  useEffect(() => { let active = true; axios.get('/api/commerce-policy').then((r) => { if (active) setPolicy(r.data); }).catch(() => {}); return () => { active = false; }; }, []);
  return policy;
}
export function deliveryEstimate(policy: CommercePolicy | null) {
  return policy?.operationalApproved
    ? `Standard processing: ${policy.processingMinDays}–${policy.processingMaxDays} business days. Estimated delivery: ${policy.deliveryMinDays}–${policy.deliveryMaxDays} business days after dispatch. Estimates are not guaranteed dates.`
    : 'Contact Artopus to confirm processing and delivery estimates before purchase.';
}
export function optionReturnText(product: { type: string; isCustom?: boolean; isPersonalized?: boolean }, option: string, variant?: { isCustom?: boolean; isPersonalized?: boolean }) {
  const custom = product.isCustom || product.isPersonalized || variant?.isCustom || variant?.isPersonalized;
  const eligible = !custom && (option === 'print' || option.startsWith('print-') || product.type === 'merchandise');
  return eligible ? 'Discretionary returns within seven calendar days of actual delivery. Customer pays reverse shipping.'
    : 'This option is excluded from discretionary returns. Statutory remedies remain available.';
}
