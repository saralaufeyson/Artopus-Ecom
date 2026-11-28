import mongoose from 'mongoose';

const OrderItemSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  title: { type: String, required: true },
  price: { type: Number, required: true },
  quantity: { type: Number, required: true, min: 1 },
  artistEmail: { type: String },
  artistId: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist' },
  buyerOption: { type: String, enum: ['painting', 'original', 'print', 'canvas-sketch', 'print-a5', 'print-a4', 'print-a3', 'outline-sketch', 'colored-version'], default: 'painting' },
  buyerOptionLabel: { type: String },
  purchasePolicy: { type: mongoose.Schema.Types.Mixed },
  lineSubtotal: Number,
  lineDiscount: Number,
  lineTax: Number,
  lineTotal: Number,
  claimedReturnQuantity: { type: Number, default: 0 },
  cancelledQuantity: { type: Number, default: 0 },
  dispatchedAt: Date,
  deliveredAt: Date,
  productionStartedAt: Date,
});

const AddressSchema = new mongoose.Schema({
  street: { type: String, required: true },
  city: { type: String, required: true },
  state: { type: String, required: true },
  zip: { type: String, required: true },
  country: { type: String, required: true },
});

const OrderSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    items: { type: [OrderItemSchema], validate: [(arr) => arr && arr.length > 0, 'Order must have at least one item'] },
    subtotal: { type: Number, required: true, default: 0 },
    couponCode: { type: String },
    couponId: { type: mongoose.Schema.Types.ObjectId, ref: 'Coupon' },
    discountAmount: { type: Number, default: 0, min: 0 },
    taxRate: { type: Number, default: 0, min: 0, max: 1 },
    taxAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true },
    shippingAmount: Number,
    shippingTaxTreatment: String,
    shippingTaxAmount: { type: Number, default: null },
    policyVersion: String,
    policySnapshot: { type: mongoose.Schema.Types.Mixed },
    totalBreakdown: { type: mongoose.Schema.Types.Mixed },
    quotedShippingAddress: { type: mongoose.Schema.Types.Mixed },
    deliveredAt: Date,
    dispatchedAt: Date,
    cancellationStatus: String,
    shippingRefundReserved: { type: Boolean, default: false },
    verifiedRefundPaise: { type: Number, default: 0 },
    claimedRefundPaise: { type: Number, default: 0 },
    paymentIntentId: { type: String, required: true },
    paymentProvider: { type: String, enum: ['stripe', 'phonepe', 'mock'], default: 'mock' },
    // Cross-process claim: callbacks and status polling must not fulfill the same order twice.
    paymentProcessing: { type: Boolean, default: false, select: false },
    status: { type: String, enum: ['created', 'succeeded', 'failed', 'shipped', 'delivered'], default: 'created' },
    shippingAddress: { type: AddressSchema, required: true },
    expectedDeliveryDate: { type: Date },
    deliveryPartner: { type: String },
    trackingNumber: { type: String },
    trackingUrl: { type: String },
    statusHistory: {
      type: [{
        status: { type: String, required: true },
        note: { type: String },
        updatedAt: { type: Date, default: Date.now },
      }],
      default: [],
    },
  },
  { timestamps: true, optimisticConcurrency: true }
);

export default mongoose.model('Order', OrderSchema);
