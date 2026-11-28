import mongoose from 'mongoose';

const ProductSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['original-artwork', 'merchandise'], required: true },
    title: { type: String, required: true },
    description: { type: String, required: true },
    isCustom: { type: Boolean, default: false },
    isPersonalized: { type: Boolean, default: false },
    customTimeline: { type: String, default: '' },
    price: { type: Number, required: true, min: 0 },
    category: { type: String, required: true },
    imageUrl: { type: String, required: true },
    stockQuantity: { type: Number, default: 0 },
    inventoryStatus: { type: String, enum: ['available', 'reserved', 'sold'], default: 'available' },
    reservedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
    reservationExpiresAt: { type: Date },
    artistId: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist', required: false },
    artistUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    artistName: { type: String, required: false },
    artistEmail: { type: String },
    medium: { type: String },
    style: { type: String },
    colors: { type: [String], default: [] },
    subjects: { type: [String], default: [] },
    moods: { type: [String], default: [] },
    tags: { type: [String], default: [] },
    dimensions: { type: String },
    year: { type: String },
    videoUrl: { type: String },
    outlineSketchPrice: { type: Number, min: 0, default: 0 },
    coloringPrice: { type: Number, min: 0, default: 0 },
    printPrice: { type: Number, min: 0, default: 0 },
    canvasSketchPrice: { type: Number, min: 0, default: 0 },
    canvasSketchImageUrl: { type: String },
    images: { type: [String], default: [] },
    variants: {
      type: [
        {
          category: { type: String, required: true },
          isCustom: { type: Boolean, default: false },
          isPersonalized: { type: Boolean, default: false },
          customTimeline: { type: String, default: '' },
          size: { type: String },
          price: { type: Number },
          dimensions: { type: String },
          stockQuantity: { type: Number }
        }
      ],
      default: []
    },
    approvalStatus: { type: String, enum: ['draft', 'pending', 'approved', 'rejected'], default: 'approved' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

ProductSchema.index({ category: 1 });
ProductSchema.index({ medium: 1 });
ProductSchema.index({ style: 1 });
ProductSchema.index({ colors: 1 });
ProductSchema.index({ subjects: 1 });
ProductSchema.index({ moods: 1 });
ProductSchema.index({ tags: 1 });

// Keep the original variant and listing-level stock in sync.
ProductSchema.pre('save', function () {
  if (this.type === 'original-artwork') {
    if (this.stockQuantity > 1) this.stockQuantity = 1;
    const originalVariant = this.variants?.find((variant) => variant.category === 'Original');
    if (originalVariant) originalVariant.stockQuantity = this.stockQuantity;
  }
  const hasVariantStock = this.variants?.some((variant) => Number(variant.stockQuantity || 0) > 0);
  this.inventoryStatus = this.stockQuantity > 0 || hasVariantStock ? 'available' : 'sold';
  if (this.images && this.images.length > 0) {
    this.imageUrl = this.images[0];
  }
});

export default mongoose.model('Product', ProductSchema);
