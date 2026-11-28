import express from 'express';
import mongoose from 'mongoose';
import { createHash } from 'node:crypto';
import Return from '../models/Return.js';
import Order from '../models/Order.js';
import { authMiddleware } from '../middleware/auth.js';
import { adminMiddleware } from '../middleware/admin.js';
import { discretionaryEligibility, getCommercePolicy, PAID_STATUSES, policyError } from '../utils/commercePolicy.js';
import { fetchPhonePeRefundStatus } from '../utils/phonepe.js';

const router = express.Router();
const reasons = [
  { code: 'changed_mind', label: 'Changed my mind', kind: 'discretionary' },
  { code: 'unwanted', label: 'No longer needed', kind: 'discretionary' },
  { code: 'damaged', label: 'Damaged product', kind: 'statutory' },
  { code: 'defective', label: 'Defective product', kind: 'statutory' },
  { code: 'incorrect', label: 'Incorrect product', kind: 'statutory' },
  { code: 'not_as_described', label: 'Materially misrepresented product', kind: 'statutory' },
  { code: 'late_delivery', label: 'Late or missing delivery', kind: 'statutory' },
  { code: 'cancel', label: 'Cancel items', kind: 'cancellation' },
  { code: 'grievance', label: 'Grievance / other statutory complaint', kind: 'grievance' },
];
const paise = (amount) => Math.round(amount * 100);
async function transaction(work) {
  const session = await mongoose.startSession();
  try { return await session.withTransaction(() => work(session)); }
  catch (error) {
    if (error.code === 20) throw policyError('This operation requires a transaction-capable database. Contact Artopus for assistance.', 503);
    throw error;
  } finally { await session.endSession(); }
}

router.get('/config/reasons', (req, res) => res.json({ reasons, returnWindow: 'Seven calendar days from actual delivery for eligible purchased options. Statutory rights are preserved.' }));
router.get('/eligibility/:orderId', authMiddleware, async (req, res, next) => {
  try {
    const order = await Order.findOne({ _id: req.params.orderId, customer: req.user._id });
    if (!order) throw policyError('Order not found', 404);
    return res.json({ policyVersion: order.policyVersion, items: order.items.map((item) => ({ orderItemId: item._id,
      title: item.title, buyerOptionLabel: item.buyerOptionLabel, quantity: item.quantity,
      availableQuantity: item.quantity - item.claimedReturnQuantity,
      discretionary: discretionaryEligibility(order, item), statutoryComplaintAllowed: true })) });
  } catch (error) { return next(error); }
});

router.post('/', authMiddleware, async (req, res, next) => {
  try {
    const { orderId, reason, description, photos = [], items = [] } = req.body;
    const selectedReason = reasons.find((entry) => entry.code === reason);
    const key = req.body.idempotencyKey;
    if (orderId && !mongoose.isValidObjectId(orderId)) throw policyError('Invalid order reference.');
    if (!selectedReason || typeof description !== 'string' || !description.trim() || description.length > 5000
      || typeof key !== 'string' || !/^[a-zA-Z0-9_-]{8,100}$/.test(key)
      || !Array.isArray(items) || !Array.isArray(photos) || photos.length > 5 || photos.some((url) => typeof url !== 'string' || !/^https:\/\//.test(url))) throw policyError('Supply a valid reason, description, items and request reference.');
    const fingerprint = createHash('sha256').update(JSON.stringify({ orderId, reason, description, photos, items })).digest('hex');
    const previous = await Return.findOne({ customerId: req.user._id, idempotencyKey: key });
    if (previous) {
      if (previous.requestFingerprint !== fingerprint) throw policyError('Request reference already used for different details.', 409);
      return res.json({ data: previous, message: 'Request already received.' });
    }
    const policy = await getCommercePolicy();
    const result = await transaction(async (session) => {
      const order = orderId ? await Order.findOne({ _id: orderId, customer: req.user._id }).session(session) : null;
      if (orderId && !order) throw policyError('Order not found', 404);
      const kind = selectedReason.kind;
      if (kind !== 'grievance' && (!order || !PAID_STATUSES.includes(order.status))) throw policyError('Select an order with verified payment. For other issues submit a grievance.');
      if (kind !== 'grievance' && !items.length) throw policyError('Select at least one purchased item.');
      const selections = [];
      const seen = new Set();
      let requestedPaise = 0;
      let manualReview = !order?.policySnapshot;
      for (const selection of items) {
        const item = order?.items.id(selection.orderItemId);
        if (!item || seen.has(String(item._id)) || !Number.isSafeInteger(selection.quantity) || selection.quantity < 1 || selection.quantity > item.quantity) throw policyError('Invalid purchased item or quantity.');
        seen.add(String(item._id));
        if (kind === 'grievance') continue;
        if (kind === 'discretionary') {
          const eligibility = discretionaryEligibility(order, item);
          if (!eligibility.eligible && !eligibility.manualReview) throw policyError(eligibility.reason);
          manualReview ||= Boolean(eligibility.manualReview);
        }
        if (kind === 'cancellation') {
          const settings = order.policySnapshot;
          const dispatched = item.dispatchedAt || item.deliveredAt || ['shipped', 'delivered'].includes(order.status);
          const canCancel = settings?.operationalApproved && !dispatched && (item.purchasePolicy?.isCustom
            ? settings.customCancellationBeforeProduction && !item.productionStartedAt
            : settings.standardCancellationBeforeDispatch);
          manualReview ||= !canCancel;
        }
        const remaining = item.quantity - item.claimedReturnQuantity;
        // A further statutory complaint is recorded even when compensation is already claimed.
        const claimedQuantity = kind === 'statutory' ? Math.min(selection.quantity, remaining) : selection.quantity;
        if (claimedQuantity > remaining) throw policyError('These units already have a return or cancellation request.', 409);
        if (claimedQuantity !== selection.quantity) manualReview = true;
        const linePaise = paise(item.lineTotal ?? item.price * item.quantity);
        const start = item.claimedReturnQuantity;
        const amountPaise = Math.round(linePaise * (start + claimedQuantity) / item.quantity) - Math.round(linePaise * start / item.quantity);
        item.claimedReturnQuantity += claimedQuantity;
        requestedPaise += amountPaise;
        selections.push({ orderItemId: item._id, quantity: selection.quantity, claimedQuantity, amountPaise });
      }
      const fullCancellation = selectedReason.kind === 'cancellation' && !manualReview
        && order.items.every((item) => item.cancelledQuantity + (selections.find((entry) => String(entry.orderItemId) === String(item._id))?.claimedQuantity || 0) === item.quantity);
      const includesShipping = fullCancellation && !order.shippingRefundReserved && Number.isFinite(order.shippingAmount);
      if (includesShipping) { requestedPaise += paise(order.shippingAmount); order.shippingRefundReserved = true; }
      if (order && order.claimedRefundPaise + requestedPaise > paise(order.totalAmount)) throw policyError('The order refund limit has already been reserved.', 409);
      const autoCancel = selectedReason.kind === 'cancellation' && !manualReview;
      if (autoCancel) {
        for (const entry of selections) order.items.id(entry.orderItemId).cancelledQuantity += entry.claimedQuantity;
        order.cancellationStatus = fullCancellation ? 'cancelled' : 'partially_cancelled';
      }
      if (order) {
        order.claimedRefundPaise += requestedPaise;
        await order.save({ session });
      }
      const now = new Date();
      const due = new Date(now);
      const day = due.getUTCDate(); due.setUTCDate(1); due.setUTCMonth(due.getUTCMonth() + policy.grievanceResolutionMonths);
      const lastDay = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth() + 1, 0)).getUTCDate();
      due.setUTCDate(Math.min(day, lastDay));
      const [record] = await Return.create([{ orderId: order?._id, customerId: req.user._id, kind,
        reason: { code: reason, label: selectedReason.label }, description: description.trim(), photos,
        items: selections, requestedAmount: requestedPaise / 100, approvedAmount: autoCancel ? requestedPaise / 100 : 0,
        refundReservationPaise: requestedPaise, includesShipping,
        status: autoCancel ? 'approved' : 'requested', manualReview,
        policyVersion: order?.policyVersion, policySnapshot: order?.policySnapshot,
        reverseShippingPayer: kind === 'discretionary' ? 'customer' : kind === 'statutory' && reason !== 'late_delivery' ? 'artopus' : 'not_applicable',
        idempotencyKey: key, requestFingerprint: fingerprint,
        acknowledgementDueAt: new Date(now.getTime() + policy.grievanceAcknowledgementHours * 3600000), resolutionDueAt: due,
      }], { session });
      return record;
    });
    return res.status(201).json({ data: result, message: 'Request received. Keep the reference to track progress.' });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Request already received. Refresh your requests.' });
    return next(error);
  }
});

router.get('/', authMiddleware, async (req, res, next) => {
  try { return res.json(await Return.find(req.user.role === 'admin' ? {} : { customerId: req.user._id }).populate('orderId').populate('customerId', 'name email').sort({ createdAt: -1 })); }
  catch (error) { return next(error); }
});
router.get('/:id', authMiddleware, async (req, res, next) => {
  try {
    const record = await Return.findOne({ _id: req.params.id, ...(req.user.role === 'admin' ? {} : { customerId: req.user._id }) }).populate('orderId').populate('customerId', 'name email');
    if (!record) throw policyError('Request not found', 404);
    return res.json(record);
  } catch (error) { return next(error); }
});

router.put('/:id/:action', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const result = await transaction(async (session) => {
      const record = await Return.findById(req.params.id).session(session);
      if (!record) throw policyError('Request not found', 404);
      const order = record.orderId ? await Order.findById(record.orderId).session(session) : null;
      const action = req.params.action;
      if (action === 'approve') {
        if (record.status !== 'requested' || !order || record.kind === 'grievance') throw policyError('This request cannot be approved for refund.');
        const amount = req.body.approvedAmount ?? record.requestedAmount;
        if (!Number.isFinite(amount) || amount < 0 || Math.abs(paise(amount) - amount * 100) > 0.000001) throw policyError('Approved amount must be within the reserved historical purchase amount.');
        const additionalPaise = Math.max(0, paise(amount) - record.refundReservationPaise);
        if (additionalPaise) {
          if (!['statutory', 'cancellation'].includes(record.kind) || !req.body.additionalRemedyConfirmed || !req.body.adminNotes?.trim()
            || order.claimedRefundPaise + additionalPaise > paise(order.totalAmount)) throw policyError('Document the additional statutory/cancellation remedy within the unreserved paid amount.');
          record.refundReservationPaise += additionalPaise; order.claimedRefundPaise += additionalPaise;
        }
        if (paise(amount) < record.refundReservationPaise) {
          order.claimedRefundPaise -= record.refundReservationPaise - paise(amount);
          record.refundReservationPaise = paise(amount);
        }
        if (record.kind === 'cancellation') {
          // Manual review must not silently cancel items that have since shipped or entered production.
          if (!req.body.reviewConfirmed || !req.body.adminNotes?.trim()) throw policyError('Document the cancellation review before approval.');
          for (const entry of record.items) order.items.id(entry.orderItemId).cancelledQuantity += entry.claimedQuantity;
          order.cancellationStatus = order.items.every((item) => item.cancelledQuantity === item.quantity) ? 'cancelled' : 'partially_cancelled';
        }
        record.approvedAmount = amount;
        record.status = 'approved';
        record.adminNotes = req.body.adminNotes || '';
        if (order) await order.save({ session });
      } else if (action === 'reject') {
        if (record.status !== 'requested' || !req.body.rejectionReason?.trim()) throw policyError('A pending request and documented reason are required.');
        record.status = 'rejected'; record.rejectionReason = req.body.rejectionReason;
        if (order) {
          for (const entry of record.items) order.items.id(entry.orderItemId).claimedReturnQuantity -= entry.claimedQuantity;
          order.claimedRefundPaise -= record.refundReservationPaise;
          await order.save({ session });
        }
      } else if (action === 'mark-received') {
        if (!['approved', 'refund_pending', 'refund_failed', 'refunded', 'completed'].includes(record.status)) throw policyError('Approve the return before recording receipt.');
        record.returnReceivedDate ||= new Date();
        if (record.refundVerifiedAt) record.status = 'completed';
      } else if (action === 'acknowledge') {
        record.acknowledgedAt ||= new Date();
      } else if (action === 'resolve') {
        if (!req.body.resolution?.trim() || !((record.kind === 'grievance' && ['requested', 'resolved'].includes(record.status)) || (record.status === 'approved' && record.approvedAmount === 0))) throw policyError('A grievance and documented resolution are required. Monetary requests must use the refund workflow.');
        record.resolution = req.body.resolution; record.resolvedAt ||= new Date(); record.status = 'resolved';
      } else throw policyError('Invalid action');
      await record.save({ session }); return record;
    });
    return res.json({ data: result });
  } catch (error) { return next(error); }
});

router.post('/:id/process-refund', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const record = await Return.findById(req.params.id);
    if (!record) throw policyError('Request not found', 404);
    if (record.refundVerifiedAt) return res.json({ data: record, message: 'Refund was already verified.' });
    if (!['approved', 'refund_pending', 'refund_failed'].includes(record.status) || record.approvedAmount <= 0) throw policyError('A positive approved refund is required.');
    const order = await Order.findById(record.orderId);
    if (!order || !PAID_STATUSES.includes(order.status)) throw policyError('Verified payment is required.');
    let evidence;
    let reference;
    if (req.body.manualEvidence) {
      const supplied = req.body.manualEvidence;
      const completedAt = new Date(supplied.completedAt);
      if (typeof supplied.transactionReference !== 'string' || !supplied.transactionReference.trim()
        || typeof supplied.documentUrl !== 'string' || !/^https:\/\//.test(supplied.documentUrl)
        || typeof supplied.note !== 'string' || !supplied.note.trim()
        || supplied.amount !== record.approvedAmount || supplied.originalPaymentMethod !== true
        || !Number.isFinite(completedAt.getTime()) || completedAt > new Date() || completedAt < order.createdAt) throw policyError('Document a completed original-method refund: exact amount, transaction reference, evidence URL, note and completion timestamp.');
      reference = supplied.transactionReference.trim();
      evidence = { ...supplied, completedAt, source: 'documented_manual', recordedBy: req.user._id };
    } else {
      reference = req.body.merchantRefundId;
      if (order.paymentProvider !== 'phonepe' || typeof reference !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(reference)) throw policyError('Supply a PhonePe refund reference for verification, or documented evidence of a completed manual refund.');
      let confirmation;
      try { confirmation = await fetchPhonePeRefundStatus(reference); }
      catch { throw policyError('Refund confirmation is unavailable. No completed refund has been recorded.', 502); }
      if (confirmation.merchantRefundId !== reference || confirmation.originalMerchantOrderId !== order.paymentIntentId
        || confirmation.amount !== paise(record.approvedAmount)) throw policyError('Refund confirmation does not match this order and approved amount.', 502);
      if (confirmation.state !== 'COMPLETED') {
        const pending = await Return.findOneAndUpdate({ _id: record._id, status: { $in: ['approved', 'refund_pending', 'refund_failed'] }, refundVerifiedAt: { $exists: false } },
          { $set: { status: ['FAILED', 'CANCELLED'].includes(confirmation.state) ? 'refund_failed' : 'refund_pending', refundTransactionId: reference, refundInitiatedDate: new Date() } }, { new: true });
        return res.status(202).json({ data: pending || await Return.findById(record._id), message: 'Provider has not confirmed completion.' });
      }
      evidence = { source: 'phonepe_verified', merchantRefundId: reference, originalMerchantOrderId: confirmation.originalMerchantOrderId, amount: confirmation.amount, state: confirmation.state, recordedBy: req.user._id };
    }
    const verified = await transaction(async (session) => {
      const current = await Return.findById(record._id).session(session);
      if (current.refundVerifiedAt) return current;
      if (!['approved', 'refund_pending', 'refund_failed'].includes(current.status) || current.approvedAmount !== record.approvedAmount) throw policyError('Refund changed during verification.', 409);
      // A provider/manual transaction cannot be applied to a second request.
      if (await Return.exists({ _id: { $ne: current._id }, refundTransactionId: reference, refundVerifiedAt: { $exists: true } }).session(session)) throw policyError('This refund reference has already been recorded.', 409);
      const historicalProofs = await Return.find({ orderId: current.orderId, refundVerifiedAt: { $exists: true } }).session(session);
      const confirmedPaise = historicalProofs.reduce((sum, entry) => sum + paise(entry.approvedAmount), 0);
      const paidOrder = await Order.findById(current.orderId).session(session);
      if (!paidOrder || confirmedPaise + paise(current.approvedAmount) > paise(paidOrder.totalAmount)) throw policyError('Verified refunds would exceed the original payment.', 409);
      paidOrder.verifiedRefundPaise = confirmedPaise + paise(current.approvedAmount);
      await paidOrder.save({ session });
      current.refundTransactionId = reference; current.refundEvidence = evidence;
      current.refundVerifiedAt = new Date(); current.status = current.returnReceivedDate ? 'completed' : 'refunded';
      await current.save({ session }); return current;
    });
    return res.json({ data: verified, message: 'Completed refund verified.' });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'This refund reference is already recorded.' });
    return next(error);
  }
});

export default router;
