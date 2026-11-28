import React, { useContext, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { CartContext } from '../contexts/CartContext';
import { commerceError, deliveryEstimate, useCommercePolicy } from '../utils/commercePolicy';

interface Shipping { street: string; city: string; state: string; zip: string; country: string }
interface Quote {
  fingerprint: string; subtotal: number; discountAmount: number; taxAmount: number;
  shippingAmount: number; totalAmount: number; canPay: boolean; paymentUnavailableReason: string;
  items: Array<{ title: string; quantity: number; buyerOptionLabel: string; purchasePolicy: { discretionaryEligible: boolean; customTimeline: string } }>;
}
const Checkout: React.FC = () => {
  const { cart } = useContext(CartContext)!;
  const navigate = useNavigate();
  const policy = useCommercePolicy();
  const [shipping, setShipping] = useState<Shipping>(() => {
    try { return { street: '', city: '', state: '', zip: '', ...JSON.parse(sessionStorage.getItem('checkout-address') || '{}'), country: 'India' }; }
    catch { return { street: '', city: '', state: '', zip: '', country: 'India' }; }
  });
  const [coupon, setCoupon] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const edited = useRef(false);
  const hadDraft = useRef(Boolean(sessionStorage.getItem('checkout-address')));
  const items = cart.map((item) => ({ productId: item.productId || item.id, quantity: item.quantity, buyerOption: item.buyerOption || 'painting' }));
  const requestKey = JSON.stringify({ items, shippingAddress: shipping, couponCode: coupon.trim() || undefined });
  useEffect(() => {
    axios.get('/api/auth/me').then((r) => {
      if (!edited.current && !hadDraft.current && r.data.shippingAddress) setShipping({ ...r.data.shippingAddress, country: 'India' });
    }).catch(() => {});
  }, []);
  useEffect(() => {
    setQuote(null);
    const draft = JSON.parse(requestKey);
    const address = draft.shippingAddress as Shipping;
    sessionStorage.setItem('checkout-address', JSON.stringify(address));
    if (!draft.items.length || !address.street.trim() || !address.city.trim() || !address.state.trim() || !/^[1-9]\d{5}$/.test(address.zip)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      axios.post('/api/payments/quote', JSON.parse(requestKey), { signal: controller.signal })
        .then((r) => { if (!controller.signal.aborted) setQuote(r.data); })
        .catch((e) => { if (!controller.signal.aborted) setError(e.response?.data?.message || 'Could not refresh your quote. Try again.'); });
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [requestKey, revision]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!quote?.canPay || loading) return;
    setLoading(true); setError('');
    try {
      const response = await axios.post('/api/payments/create-intent', { ...JSON.parse(requestKey), quoteFingerprint: quote.fingerprint });
      const { orderId, redirectUrl, provider, totalAmount } = response.data;
      localStorage.setItem(`pending-cart:${orderId}`, JSON.stringify(cart.map(({ id, quantity }) => ({ id, quantity }))));
      if (totalAmount !== quote.totalAmount) { setError('The payable amount changed. Review this order before making payment.'); return; }
      axios.patch('/api/auth/shipping-address', shipping).catch(() => {});
      if (provider === 'mock') { navigate(`/order-success/${orderId}`); return; }
      if (redirectUrl) { window.location.assign(redirectUrl); return; }
      setError('Payment could not be opened. Your cart has been saved. Contact Artopus if you have already paid.');
    } catch (e: unknown) {
      setError(commerceError(e, 'Payment could not be started. Your cart is saved.'));
      setQuote(null); setRevision((value) => value + 1);
    } finally { setLoading(false); }
  };
  if (!cart.length) return <div className="container-custom py-12"><h1>Your cart is empty</h1><Link to="/shop">Browse products</Link></div>;
  return <div className="container-custom py-12"><h1 className="text-3xl font-bold mb-6">Checkout</h1>
    <form onSubmit={submit} className="checkout-container">
      <div className="checkout-card space-y-4"><h2 className="text-xl font-bold">Delivery address</h2>
        {(['street', 'city', 'state', 'zip'] as const).map((field) => <label key={field} className="block">{field === 'zip' ? 'Indian PIN code' : field.charAt(0).toUpperCase() + field.slice(1)}
          <input className="checkout-input mt-1" required value={shipping[field]} inputMode={field === 'zip' ? 'numeric' : 'text'} maxLength={field === 'zip' ? 6 : 200}
            pattern={field === 'zip' ? '[1-9][0-9]{5}' : undefined} onChange={(e) => { edited.current = true; setQuote(null); setShipping({ ...shipping, [field]: e.target.value }); }} />
        </label>)}
        <p>India only, subject to serviceability. Shipping ₹99 per order, inclusive of applicable shipping GST.</p>
        <p className="text-sm">{deliveryEstimate(policy)} Custom timelines are shown with the selected item.</p>
        <label className="block">Coupon code (optional)<input className="checkout-input mt-1" value={coupon} onChange={(e) => { setQuote(null); setCoupon(e.target.value.toUpperCase()); }} /></label>
        <p className="text-sm">PhonePe handles payment securely. Your cart stays saved until payment is verified.</p>
        <Link className="underline" to="/return-refund-cancellation-policy">Returns, cancellations and statutory remedies</Link>
      </div>
      <aside className="checkout-card space-y-4" aria-live="polite"><h2 className="text-xl font-bold">Order summary</h2>
        {quote ? <>
          {quote.items.map((item, index) => <div key={index} className="border-b pb-3"><p>{item.title} · {item.buyerOptionLabel} × {item.quantity}</p>
            <p className="text-sm">{item.purchasePolicy.discretionaryEligible ? 'Seven-calendar-day discretionary returns from actual delivery; customer pays reverse shipping.' : 'Excluded from discretionary returns. Statutory remedies remain available.'}</p>
            {item.purchasePolicy.customTimeline && <p>Custom timeline: {item.purchasePolicy.customTimeline}</p>}
          </div>)}
          <p className="flex justify-between"><span>Items</span><span>₹{quote.subtotal.toFixed(2)}</span></p>
          {quote.discountAmount > 0 && <p className="flex justify-between"><span>Discount</span><span>−₹{quote.discountAmount.toFixed(2)}</span></p>}
          <p className="flex justify-between"><span>Product tax</span><span>₹{quote.taxAmount.toFixed(2)}</span></p>
          <p className="flex justify-between"><span>Shipping (GST inclusive)</span><span>₹{quote.shippingAmount.toFixed(2)}</span></p>
          <p className="flex justify-between text-xl font-bold" data-testid="payable-total"><span>Payable total</span><span>₹{quote.totalAmount.toFixed(2)}</span></p>
          {!quote.canPay && <p role="status">{quote.paymentUnavailableReason}</p>}
        </> : <p>Enter your complete address to get the current payable total and check serviceability.</p>}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="auth-button" disabled={loading || !quote?.canPay}>{loading ? 'Opening payment…' : 'Continue to PhonePe'}</button>
        <button type="button" className="underline" onClick={() => setRevision((value) => value + 1)}>Refresh quote</button>
        <Link to="/cart" className="block underline">Back to cart</Link>
      </aside>
    </form></div>;
};
export default Checkout;
