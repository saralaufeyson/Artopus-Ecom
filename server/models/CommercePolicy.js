import mongoose from 'mongoose';

// Each approved revision is a new document. Orders retain their own immutable snapshot.
const schema = new mongoose.Schema({
  version: { type: String, required: true, unique: true },
  operationalApproved: { type: Boolean, default: false },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  serviceablePincodes: { type: [String], default: [] },
  shippingGstRate: { type: Number, min: 0, max: 100, default: null },
  accountantConfirmed: { type: Boolean, default: false },
  processingMinDays: { type: Number, default: 2, min: 0 },
  processingMaxDays: { type: Number, default: 5, min: 0 },
  deliveryMinDays: { type: Number, default: 5, min: 0 },
  deliveryMaxDays: { type: Number, default: 7, min: 0 },
  standardCancellationBeforeDispatch: { type: Boolean, default: true },
  customCancellationBeforeProduction: { type: Boolean, default: true },
  refundInitiationBusinessDays: { type: Number, default: 5, min: 0 },
  grievanceAcknowledgementHours: { type: Number, default: 48, min: 0, max: 48 },
  grievanceResolutionMonths: { type: Number, default: 1, min: 1, max: 1 },
}, { timestamps: true });

export default mongoose.model('CommercePolicy', schema);
