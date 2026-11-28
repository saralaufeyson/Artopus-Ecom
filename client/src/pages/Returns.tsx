import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';
import { commerceError } from '../utils/commercePolicy';

export interface ReturnRequest {
  _id: string; orderId?: { _id: string }; kind: string; reason: { label: string };
  description: string; requestedAmount: number; approvedAmount: number; status: string;
  manualReview: boolean; reverseShippingPayer: string; rejectionReason?: string;
  refundTransactionId?: string; refundVerifiedAt?: string; createdAt: string;
  acknowledgedAt?: string; acknowledgementDueAt?: string; resolutionDueAt?: string; resolution?: string;
  returnReceivedDate?: string;
}
interface Order { _id: string; totalAmount: number; status: string }
interface Item { orderItemId: string; title: string; buyerOptionLabel: string; quantity: number; availableQuantity: number; discretionary: { eligible: boolean; reason: string; deadline?: string; manualReview?: boolean } }
const Returns: React.FC = () => {
  const params = useParams();
  const [requests, setRequests] = useState<ReturnRequest[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderId, setOrderId] = useState(params.orderId || '');
  const [reasons, setReasons] = useState<Array<{ code: string; label: string; kind: string }>>([]);
  const [reason, setReason] = useState('changed_mind');
  const [description, setDescription] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const reference = useRef(crypto.randomUUID());
  const kind = reasons.find((r) => r.code === reason)?.kind;
  const reload = () => axios.get('/api/returns').then((r) => setRequests(r.data));
  useEffect(() => {
    Promise.all([reload(), axios.get('/api/orders/my-orders').then((r) => setOrders(r.data)), axios.get('/api/returns/config/reasons').then((r) => setReasons(r.data.reasons))])
      .catch(() => setError('Could not load requests. Refresh to try again.'));
  }, []);
  useEffect(() => {
    const controller = new AbortController(); setItems([]); setQuantities({});
    if (orderId) axios.get(`/api/returns/eligibility/${orderId}`, { signal: controller.signal }).then((r) => setItems(r.data.items)).catch((e) => { if (!controller.signal.aborted) setError(e.response?.data?.message || 'Could not load purchased items.'); });
    return () => controller.abort();
  }, [orderId]);
  useEffect(() => { reference.current = crypto.randomUUID(); }, [orderId, reason, description, quantities]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const r = await axios.post('/api/returns', { orderId: orderId || undefined, reason, description, idempotencyKey: reference.current,
        items: kind === 'grievance' ? [] : Object.entries(quantities).filter(([, quantity]) => quantity > 0).map(([orderItemId, quantity]) => ({ orderItemId, quantity })) });
      setMessage(`Request received. Reference: ${r.data.data._id}`); setDescription(''); setQuantities({}); await reload();
    } catch (e: unknown) { setError(commerceError(e, 'Submission could not be confirmed. Retry with the same details.')); }
    finally { setBusy(false); }
  };
  return <div className="container-custom py-12 max-w-4xl"><h1 className="text-3xl font-bold mb-4">Returns & Grievances</h1>
    <p className="mb-4">Seven-calendar-day discretionary returns apply to eligible purchased options from actual delivery. Statutory complaints, including late delivery, remain available for every category. <Link className="underline" to="/return-refund-cancellation-policy">Read the policy</Link>.</p>
    <form onSubmit={submit} className="checkout-card space-y-4"><h2 className="text-xl font-bold">Submit a request</h2>
      <label className="block">Reason<select className="checkout-input" value={reason} onChange={(e) => setReason(e.target.value)} disabled={busy}>{reasons.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}</select></label>
      <label className="block">Order {kind === 'grievance' ? '(optional)' : ''}<select className="checkout-input" value={orderId} required={kind !== 'grievance'} onChange={(e) => setOrderId(e.target.value)} disabled={busy}><option value="">Select an order</option>{orders.map((o) => <option key={o._id} value={o._id}>#{o._id.slice(-8)} · {o.status} · ₹{o.totalAmount.toFixed(2)}</option>)}</select></label>
      {kind !== 'grievance' && items.map((item) => <div key={item.orderItemId} className="border-b pb-3"><p>{item.title} · {item.buyerOptionLabel}</p><p className="text-sm">{item.discretionary.eligible ? `Discretionary deadline: ${new Date(item.discretionary.deadline!).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST` : item.discretionary.reason} Statutory complaints remain available.</p>
        <label>Quantity<input aria-label={`Quantity for ${item.title} ${item.buyerOptionLabel}`} className="checkout-input" type="number" min="0" max={kind === 'statutory' ? item.quantity : item.availableQuantity} value={quantities[item.orderItemId] || 0} onChange={(e) => setQuantities({ ...quantities, [item.orderItemId]: Number(e.target.value) })} disabled={busy} /></label>
      </div>)}
      <label className="block">Details<textarea className="checkout-input" required maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} disabled={busy} /></label>
      {kind === 'discretionary' && <p>Customer pays reverse shipping. For damaged, defective, incorrect or materially misrepresented items, choose the matching statutory reason.</p>}
      <button className="auth-button" disabled={busy}>{busy ? 'Submitting…' : 'Submit request'}</button>
      {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    </form>
    <h2 className="text-xl font-bold my-6">Track requests</h2><button className="underline mb-4" onClick={() => reload().catch(() => setError('Could not refresh requests.'))}>Refresh statuses</button>
    {requests.map((r) => <article key={r._id} className="checkout-card mb-4 space-y-2"><h3 className="font-bold">Reference {r._id}</h3><p>{r.reason.label} · {r.kind}</p>
      <p>Status: {r.status.replaceAll('_', ' ')}{r.manualReview ? ' · manual review required' : ''}</p><p>{r.description}</p>
      <p>Acknowledgement: {r.acknowledgedAt ? new Date(r.acknowledgedAt).toLocaleString() : r.acknowledgementDueAt ? `Pending; due ${new Date(r.acknowledgementDueAt).toLocaleString()}` : 'Historical acknowledgement not recorded; contact Artopus'}</p>
      <p>Resolution target: {r.resolutionDueAt ? new Date(r.resolutionDueAt).toLocaleString() : 'Historical target not recorded'}</p>
      {r.requestedAmount > 0 && <p>Requested: ₹{r.requestedAmount.toFixed(2)} · Approved: ₹{r.approvedAmount.toFixed(2)}</p>}
      <p>{r.refundVerifiedAt ? `Completed refund verified ${new Date(r.refundVerifiedAt).toLocaleString()}` : 'No completed refund verified.'}</p>
      {r.refundTransactionId && <p>Refund reference: {r.refundTransactionId}</p>}
      {r.reverseShippingPayer !== 'not_applicable' && <p>Applicable reverse shipping: {r.reverseShippingPayer === 'artopus' ? 'Artopus pays' : 'Customer pays'}</p>}
      {r.rejectionReason && <p>Review decision: {r.rejectionReason}</p>}{r.resolution && <p>Resolution: {r.resolution}</p>}
    </article>)}
    <p>Need help without signing in? Email <a className="underline" href="mailto:contact@artopusindia.com">contact@artopusindia.com</a> with your order or request reference.</p>
  </div>;
};
export default Returns;
