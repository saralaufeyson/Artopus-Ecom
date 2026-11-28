import mongoose from 'mongoose';

const ReturnSchema = new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  kind: { type: String, enum: ['discretionary', 'statutory', 'cancellation', 'grievance'], default: 'discretionary' },
  reason: { code: { type: String, required: true }, label: String },
  description: { type: String, required: true },
  photos: [String],
  items: [{ orderItemId: mongoose.Schema.Types.ObjectId, quantity: Number, claimedQuantity: Number, amountPaise: Number }],
  requestedAmount: { type: Number, required: true, min: 0 },
  approvedAmount: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ['requested', 'approved', 'rejected', 'refund_pending', 'refund_failed', 'refunded', 'completed', 'resolved'], default: 'requested' },
  policyVersion: String,
  policySnapshot: mongoose.Schema.Types.Mixed,
  manualReview: { type: Boolean, default: false },
  reverseShippingPayer: String,
  idempotencyKey: { type: String },
  requestFingerprint: String,
  refundReservationPaise: { type: Number, default: 0 },
  includesShipping: { type: Boolean, default: false },
  adminNotes: String,
  refundTransactionId: String,
  refundEvidence: mongoose.Schema.Types.Mixed,
  refundInitiatedDate: Date,
  refundVerifiedAt: Date,
  returnReceivedDate: Date,
  rejectionReason: String,
  requestedDate: { type: Date, default: Date.now },
  acknowledgementDueAt: Date,
  acknowledgedAt: Date,
  resolutionDueAt: Date,
  resolution: String,
  resolvedAt: Date,
}, { timestamps: true });
ReturnSchema.index({ customerId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
ReturnSchema.index({ refundTransactionId: 1 }, { unique: true, partialFilterExpression: { refundVerifiedAt: { $exists: true }, refundTransactionId: { $type: 'string' } } });
ReturnSchema.index({ orderId: 1, customerId: 1 });
export default mongoose.model('Return', ReturnSchema);
