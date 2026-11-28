import { useEffect, useState } from 'react';
import axios from 'axios';
import { commerceError } from '../utils/commercePolicy';
import { Link } from 'react-router-dom';
import type { ReturnRequest } from './Returns';

export default function AdminReturns() {
  const [requests, setRequests] = useState<ReturnRequest[]>([]);
  const [selected, setSelected] = useState<ReturnRequest | null>(null);
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [refundId, setRefundId] = useState('');
  const [manual, setManual] = useState(false);
  const [documentUrl, setDocumentUrl] = useState('');
  const [completedAt, setCompletedAt] = useState('');
  const [originalMethod, setOriginalMethod] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const reload = () => axios.get('/api/returns').then((r) => setRequests(r.data));
  useEffect(() => { reload().catch(() => setMessage('Could not load requests.')); }, []);
  const action = async (name: string) => {
    if (!selected || busy) return;
    setBusy(true); setMessage('');
    try {
      const body = name === 'process-refund' ? manual ? { manualEvidence: { transactionReference: refundId, documentUrl, note: notes, completedAt, amount: Number(amount), originalPaymentMethod: originalMethod } } : { merchantRefundId: refundId }
        : { approvedAmount: Number(amount), adminNotes: notes, reviewConfirmed: Boolean(notes.trim()), additionalRemedyConfirmed: Boolean(notes.trim()), rejectionReason: notes, resolution: notes };
      const r = name === 'process-refund' ? await axios.post(`/api/returns/${selected._id}/${name}`, body) : await axios.put(`/api/returns/${selected._id}/${name}`, body);
      setSelected(r.data.data); setMessage(r.data.message || 'Request updated.'); await reload();
    } catch (e: unknown) { setMessage(commerceError(e, 'Update could not be confirmed. Refresh before retrying.')); }
    finally { setBusy(false); }
  };
  return <div className="container-custom py-12"><Link className="underline" to="/admin">Back to administration</Link><h1 className="text-3xl font-bold my-6">Returns & Grievances</h1>
    <div className="grid md:grid-cols-2 gap-6"><div>{requests.map((r) => <button key={r._id} className="checkout-card block w-full text-left mb-3" onClick={() => { setSelected(r); setAmount(String(r.status === 'requested' ? r.requestedAmount : r.approvedAmount)); setNotes(''); setRefundId(r.refundTransactionId || ''); setManual(false); setOriginalMethod(false); setDocumentUrl(''); setCompletedAt(''); }}><strong>{r._id}</strong><p>{r.kind} · {r.reason.label} · {r.status.replaceAll('_', ' ')}</p><p>Acknowledgement {r.acknowledgedAt ? 'recorded' : 'pending'} · due {r.acknowledgementDueAt ? new Date(r.acknowledgementDueAt).toLocaleString() : 'Not recorded'}</p></button>)}</div>
    {selected && <div className="checkout-card space-y-4"><h2 className="font-bold">{selected._id}</h2><p>{selected.description}</p><p>{selected.manualReview ? 'Manual review required. Check historical terms, delivery and production evidence.' : 'Review purchased items and the recorded policy.'}</p>
      <p>For an additional statutory or cancellation remedy, enter the reviewed amount and document the reason in the notes. Total verified refunds cannot exceed the original payment.</p>
      <p>Requested ₹{selected.requestedAmount.toFixed(2)} · Approved ₹{selected.approvedAmount.toFixed(2)} · Status {selected.status}</p>
      <p>Refund completion: {selected.refundVerifiedAt || 'Unverified'}. Receipt: {selected.returnReceivedDate || 'Not recorded'}.</p>
      <label className="block">Approved / evidenced amount (INR)<input className="checkout-input" type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <label className="block">Review notes / rejection reason / grievance resolution<textarea className="checkout-input" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      <div className="flex flex-wrap gap-3">{['acknowledge', ...(selected.status === 'requested' ? selected.kind === 'grievance' ? ['resolve'] : ['approve', 'reject'] : []), ...(['approved', 'refund_pending', 'refund_failed', 'refunded'].includes(selected.status) ? ['mark-received'] : []), ...(selected.status === 'approved' && selected.approvedAmount === 0 ? ['resolve'] : [])].map((name) => <button key={name} disabled={busy} className="underline" onClick={() => action(name)}>{name.replaceAll('-', ' ')}</button>)}</div>
      {['approved', 'refund_pending', 'refund_failed'].includes(selected.status) && <fieldset className="space-y-3"><legend className="font-bold">Verify completed refund</legend><p>This records a verified existing refund. Initiate the approved refund through the original payment provider first.</p>
        <label><input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} /> Document a completed manual refund</label>
        <label className="block">{manual ? 'Completed transaction reference' : 'PhonePe merchant refund ID'}<input className="checkout-input" value={refundId} onChange={(e) => setRefundId(e.target.value)} /></label>
        {manual && <><label className="block">Evidence document URL (HTTPS)<input className="checkout-input" type="url" value={documentUrl} onChange={(e) => setDocumentUrl(e.target.value)} /></label><label className="block">Actual completion timestamp, including timezone<input className="checkout-input" placeholder="2026-11-18T15:30:00+05:30" value={completedAt} onChange={(e) => setCompletedAt(e.target.value)} /></label><label><input type="checkbox" checked={originalMethod} onChange={(e) => setOriginalMethod(e.target.checked)} /> Refund completed through the original payment method</label></>}
        <button className="auth-button" disabled={busy} onClick={() => action('process-refund')}>Verify refund</button>
      </fieldset>}
    </div>}</div><p role="status" className="my-4">{message}</p></div>;
}
