import express from 'express';
import Product from '../models/Product.js';
import Artist from '../models/Artist.js';
import { authMiddleware } from '../middleware/auth.js';
import { adminMiddleware } from '../middleware/admin.js';
import { productCreateSchema, productUpdateSchema } from '../validation/schemas.js';
import {
  getOptimizedCloudinaryUrl,
  isCloudinaryConfigured,
  uploadAssetToCloudinary,
} from '../utils/cloudinary.js';
import { notifyRole, notifyUsers } from '../utils/notifications.js';
import { getUploadedImageUrl, createUploadParser } from '../utils/upload.js';
import { normalizeInventory } from '../utils/inventory.js';

function getArtistForUser(userId) {
  return Artist.findOne({ userId, isActive: true });
}

const router = express.Router();

async function normalizeProductImage(rawImageUrl) {
  if (!rawImageUrl) return rawImageUrl;
  if (process.env.NODE_ENV === 'test') return rawImageUrl;

  if (!isCloudinaryConfigured()) return rawImageUrl;

  if (rawImageUrl.includes('/uploads/')) {
    return rawImageUrl;
  }

  if (rawImageUrl.includes('res.cloudinary.com')) {
    return getOptimizedCloudinaryUrl(rawImageUrl);
  }

  const uploadResult = await uploadAssetToCloudinary(rawImageUrl);
  return uploadResult ? getOptimizedCloudinaryUrl(uploadResult.secure_url) : rawImageUrl;
}

const publicProductConditions = [
  { isActive: true },
  {
    $or: [
      { approvalStatus: 'approved' },
      { approvalStatus: { $exists: false } },
      { approvalStatus: null },
    ],
  },
];

function getListParam(value) {
  if (!value) return [];
  return (Array.isArray(value) ? value : String(value).split(',')).map((item) => item.trim()).filter(Boolean);
}

const attributeFields = ['colors', 'subjects', 'moods', 'tags'];

function normalizeAttributeValues(value, field) {
  if (value === undefined) return undefined;
  let values = value;
  if (typeof values === 'string') {
    try {
      const parsed = JSON.parse(values);
      values = Array.isArray(parsed) ? parsed : values.split(',');
    } catch (error) {
      values = values.split(',');
    }
  }
  if (!Array.isArray(values)) return values;
  const seen = new Set();
  return values.reduce((result, item) => {
    const displayValue = String(item).trim();
    const normalizedValue = (field === 'tags' ? displayValue.toLowerCase() : displayValue).toLowerCase();
    if (displayValue && !seen.has(normalizedValue)) {
      seen.add(normalizedValue);
      result.push(field === 'tags' ? displayValue.toLowerCase() : displayValue);
    }
    return result;
  }, []);
}

function normalizeProductAttributes(body) {
  attributeFields.forEach((field) => {
    const values = normalizeAttributeValues(body[field], field);
    if (values !== undefined) body[field] = values;
  });
  return body;
}

// GET /api/products/facets - public filter values from the catalogue
router.get('/facets', async (req, res, next) => {
  try {
    const facets = await Product.aggregate([
      { $match: { $and: publicProductConditions } },
      {
        $project: {
          category: 1,
          artistId: 1,
          artistName: 1,
          medium: 1,
          style: 1,
          colors: 1,
          subjects: 1,
          moods: 1,
          tags: 1,
          availability: { $cond: [{ $eq: ['$inventoryStatus', 'sold'] }, 'sold-out', 'available'] },
          sizes: { $ifNull: ['$variants.size', []] },
        },
      },
      {
        $group: {
          _id: null,
          categories: { $addToSet: '$category' },
          artists: { $addToSet: { id: '$artistId', name: '$artistName' } },
          mediums: { $addToSet: '$medium' },
          styles: { $addToSet: '$style' },
          colors: { $addToSet: '$colors' },
          subjects: { $addToSet: '$subjects' },
          moods: { $addToSet: '$moods' },
          tags: { $addToSet: '$tags' },
          sizes: { $addToSet: '$sizes' },
          availability: { $addToSet: '$availability' },
        },
      },
    ]);

    const result = facets[0] || {};
    const uniqueValues = (values) => [...new Set(values.flat(Infinity).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
    const artists = (result.artists || [])
      .filter((artist) => artist.name)
      .reduce((items, artist) => {
        const value = String(artist.id || artist.name);
        if (!items.some((item) => item.value === value)) items.push({ value, label: artist.name });
        return items;
      }, [])
      .sort((a, b) => a.label.localeCompare(b.label));

    res.json({
      categories: uniqueValues(result.categories || []),
      artists,
      mediums: uniqueValues(result.mediums || []),
      styles: uniqueValues(result.styles || []),
      colors: uniqueValues(result.colors || []),
      subjects: uniqueValues(result.subjects || []),
      moods: uniqueValues(result.moods || []),
      sizes: uniqueValues(result.sizes || []),
      tags: uniqueValues(result.tags || []),
      availability: uniqueValues(result.availability || []),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/products?type=&category=&artist=&medium=&size=&q=&minPrice=&maxPrice=&inStock=&availability=&page=&limit=
router.get('/', async (req, res, next) => {
  try {
    const { type, q, sort, featured, minPrice, maxPrice, inStock, format, page = 1, limit = 12 } = req.query;
    const category = getListParam(req.query.category);
    const artist = getListParam(req.query.artist || req.query.artistId);
    const medium = getListParam(req.query.medium);
    const style = getListParam(req.query.style);
    const colors = getListParam(req.query.color || req.query.colors);
    const subjects = getListParam(req.query.subject || req.query.subjects);
    const moods = getListParam(req.query.mood || req.query.moods);
    const size = getListParam(req.query.size);
    const availability = getListParam(req.query.availability);
    const conditions = [...publicProductConditions];

    // Read-only format browsing. Match a format exposed by the purchase panel;
    // never advertise an original because a different print variant has stock.
    let formatStock;
    if (format === 'original') {
      conditions.push({ type: 'original-artwork' }, { $or: [
        { variants: { $elemMatch: { category: 'Original' } } },
        { 'variants.0': { $exists: false } },
      ] });
      if (size.length) conditions.push({ variants: { $elemMatch: { category: 'Original', size: { $in: size } } } });
      formatStock = { $and: [
        { inventoryStatus: { $nin: ['sold', 'reserved'] } },
        { stockQuantity: { $gt: 0 } },
        { $or: [{ 'variants.0': { $exists: false } }, { variants: { $elemMatch: { category: 'Original', stockQuantity: { $gt: 0 } } } }] },
      ] };
    } else if (format === 'print') {
      conditions.push({ variants: { $elemMatch: { category: 'Print on Demand' } } });
      formatStock = { inventoryStatus: { $ne: 'sold' }, variants: { $elemMatch: {
        category: 'Print on Demand', stockQuantity: { $gt: 0 }, ...(size.length ? { size: { $in: size } } : {}),
      } } };
      if (size.length) conditions.push({ variants: { $elemMatch: { category: 'Print on Demand', size: { $in: size } } } });
    }
    if (formatStock && (inStock === 'true' || (availability.includes('available') && !availability.includes('sold-out')))) conditions.push(formatStock);
    if (formatStock && availability.includes('sold-out') && !availability.includes('available')) conditions.push({ $nor: [formatStock] });

    if (type) conditions.push({ type });
    if (category.length) conditions.push({ category: { $in: category } });
    if (artist.length) conditions.push({ $or: [{ artistId: { $in: artist } }, { artistName: { $in: artist } }] });
    if (medium.length) conditions.push({ medium: { $in: medium } });
    if (style.length) conditions.push({ style: { $in: style } });
    if (colors.length) conditions.push({ colors: { $in: colors } });
    if (subjects.length) conditions.push({ subjects: { $in: subjects } });
    if (moods.length) conditions.push({ moods: { $in: moods } });
    if (size.length) conditions.push({ 'variants.size': { $in: size } });
    if (!formatStock && availability.length && !(availability.includes('available') && availability.includes('sold-out'))) {
      conditions.push(availability.includes('available')
        ? { $or: [{ stockQuantity: { $gt: 0 } }, { 'variants.stockQuantity': { $gt: 0 } }] }
        : { stockQuantity: { $lte: 0 }, variants: { $not: { $elemMatch: { stockQuantity: { $gt: 0 } } } } });
    }
    
    // Advanced price range filtering
    if (minPrice || maxPrice) {
      const priceCondition = {};
      if (minPrice) priceCondition.$gte = parseFloat(minPrice);
      if (maxPrice) priceCondition.$lte = parseFloat(maxPrice);
      conditions.push({ price: priceCondition });
    }

    // Stock availability filtering
    if (!formatStock && inStock === 'true') {
      conditions.push({ $or: [{ stockQuantity: { $gt: 0 } }, { 'variants.stockQuantity': { $gt: 0 } }] });
    }

    // Enhanced search
    if (q) {
      const escapedQ = String(q).replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
      conditions.push({
        $or: [
          { title: new RegExp(escapedQ, 'i') }, 
          { description: new RegExp(escapedQ, 'i') }, 
          { artistName: new RegExp(escapedQ, 'i') },
          { category: new RegExp(escapedQ, 'i') },
          { medium: new RegExp(escapedQ, 'i') },
          { style: new RegExp(escapedQ, 'i') },
          { colors: new RegExp(escapedQ, 'i') },
          { subjects: new RegExp(escapedQ, 'i') },
          { moods: new RegExp(escapedQ, 'i') },
          { tags: new RegExp(escapedQ, 'i') }
        ],
      });
    }

    const sortMap = {
      newest: { createdAt: -1 },
      price_asc: { price: 1 },
      price_desc: { price: -1 },
      title_asc: { title: 1 },
      popularity: { createdAt: -1 },
    };

    const query = Product.find({ $and: conditions });
    query.sort(sortMap[sort] || { createdAt: -1 });
    
    // Pagination
    const pageNum = Math.max(1, parseInt(page) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit) || 12));
    const skip = (pageNum - 1) * limitNum;

    if (featured === 'true') {
      query.limit(8);
    } else {
      query.skip(skip).limit(limitNum);
    }

    const products = await query;
    const total = await Product.countDocuments({ $and: conditions });

    res.json({
      data: products,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/products/admin (admin only) - Get all products including inactive ones
router.get('/admin', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const products = await Product.find().sort({ createdAt: -1 });
    res.json(products);
  } catch (err) {
    next(err);
  }
});

// GET /api/products/:id
router.get('/:id', async (req, res, next) => {
  try {
    const p = await Product.findById(req.params.id);
    if (!p) return res.status(404).json({ message: 'Product not found' });
    res.json(p);
  } catch (err) {
    next(err);
  }
});

// GET /api/products/:id/related
router.get('/:id/related', async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const related = await Product.find({
      _id: { $ne: product._id },
      isActive: true,
      category: product.category,
      $or: [
        { approvalStatus: 'approved' },
        { approvalStatus: { $exists: false } },
        { approvalStatus: null },
      ],
    })
      .sort({ createdAt: -1 })
      .limit(4);

    res.json(related);
  } catch (err) {
    next(err);
  }
});

// POST /api/products (admin only) - supports multipart/form-data with fields `image`, `canvasSketchImage`, and `images`
router.post('/', authMiddleware, adminMiddleware, (req, res, next) => {
  // Check if this is a multipart request (file upload) or JSON request (URL)
  if (req.headers['content-type'] && req.headers['content-type'].includes('multipart/form-data')) {
    // Handle file upload
    createUploadParser().fields([
      { name: 'image', maxCount: 1 },
      { name: 'canvasSketchImage', maxCount: 1 },
      { name: 'images', maxCount: 5 }
    ])(req, res, (err) => {
      if (err) return next(err);
      // Merge body and file-derived urls
      const mergedBody = { ...req.body };
      if (req.files) {
        if (req.files['image'] && req.files['image'][0]) {
          mergedBody.imageUrl = getUploadedImageUrl(req.files['image'][0]);
        }
        if (req.files['canvasSketchImage'] && req.files['canvasSketchImage'][0]) {
          mergedBody.canvasSketchImageUrl = getUploadedImageUrl(req.files['canvasSketchImage'][0]);
        }
        
        // Resolve images array placeholders
        const uploadedUrls = (req.files['images'] || []).map(file => getUploadedImageUrl(file));
        let fileIndex = 0;
        let bodyImages = [];
        if (mergedBody.images) {
          bodyImages = Array.isArray(mergedBody.images) ? mergedBody.images : [mergedBody.images];
        }
        const finalImages = bodyImages.map(img => {
          if (img.startsWith('file_')) {
            const url = uploadedUrls[fileIndex];
            fileIndex++;
            return url;
          }
          return img;
        }).filter(Boolean);
        mergedBody.images = finalImages.length === 0 ? uploadedUrls : finalImages;
        if (mergedBody.images.length > 0) {
          mergedBody.imageUrl = mergedBody.images[0];
        }
      }

      if (mergedBody.variants && typeof mergedBody.variants === 'string') {
        try {
          mergedBody.variants = JSON.parse(mergedBody.variants);
        } catch (e) {
          delete mergedBody.variants;
        }
      }

      req.body = mergedBody;
      normalizeProductAttributes(req.body);
      next();
    });
  } else {
    // Handle JSON request
    next();
  }
}, (req, res, next) => {
  normalizeProductAttributes(req.body);
  if (req.body.variants && typeof req.body.variants === 'string') {
    try {
      req.body.variants = JSON.parse(req.body.variants);
    } catch (e) {
      delete req.body.variants;
    }
  }
  // Validate the merged body
  const { error } = productCreateSchema.validate(req.body, { abortEarly: false, stripUnknown: true });
  if (error) return res.status(400).json({ message: 'Validation error', details: error.details.map(d => d.message) });
  next();
}, async (req, res, next) => {
  try {
    const normalizedImageUrl = req.body.imageUrl ? await normalizeProductImage(req.body.imageUrl) : undefined;
    const normalizedCanvasImageUrl = req.body.canvasSketchImageUrl ? await normalizeProductImage(req.body.canvasSketchImageUrl) : undefined;
    const {
      type,
      title,
      description,
      price,
      printPrice,
      canvasSketchPrice,
      category,
      stockQuantity,
      artistId,
      artistUserId,
      artistName,
      artistEmail,
      medium,
      style,
      colors,
      subjects,
      moods,
      tags,
      dimensions,
      year,
      videoUrl,
      outlineSketchPrice,
      coloringPrice,
    } = req.body;
    const inventory = normalizeInventory(type, stockQuantity, req.body.variants || []);
    const product = await Product.create({
      type,
      title,
      description,
      price: Number(price),
      printPrice: Number(printPrice || 0),
      canvasSketchPrice: Number(canvasSketchPrice || 0),
      category,
      imageUrl: normalizedImageUrl || req.body.imageUrl,
      canvasSketchImageUrl: normalizedCanvasImageUrl || req.body.canvasSketchImageUrl,
      images: req.body.images || [],
      stockQuantity: inventory.stockQuantity,
      variants: inventory.variants,
      isCustom: req.body.isCustom,
      isPersonalized: req.body.isPersonalized,
      customTimeline: req.body.customTimeline,
      inventoryStatus: inventory.inventoryStatus,
      artistId,
      artistUserId,
      artistName,
      artistEmail,
      medium,
      style,
      colors,
      subjects,
      moods,
      tags,
      dimensions,
      year,
      videoUrl,
      outlineSketchPrice: Number(outlineSketchPrice || 0),
      coloringPrice: Number(coloringPrice || 0),
      approvalStatus: 'approved',
    });

    await Promise.all([
      notifyRole('admin', {
        type: 'product_created',
        title: 'Product created',
        message: `${product.title} was added to the catalog.`,
        link: '/admin',
        metadata: { productId: product._id, approvalStatus: product.approvalStatus },
      }),
      product.artistUserId ? notifyUsers([product.artistUserId], {
        type: 'product_created',
        title: 'Product listing is live',
        message: `${product.title} has been created and is now live in the store.`,
        link: '/artist-dashboard',
        metadata: { productId: product._id, approvalStatus: product.approvalStatus },
      }) : Promise.resolve([]),
    ]);

    res.status(201).json(product);
  } catch (err) {
    next(err);
  }
});

// PUT /api/products/:id (admin only) - supports multipart/form-data with fields `image`, `canvasSketchImage`, and `images`
router.put('/:id', authMiddleware, adminMiddleware, (req, res, next) => {
  createUploadParser().fields([
    { name: 'image', maxCount: 1 },
    { name: 'canvasSketchImage', maxCount: 1 },
    { name: 'images', maxCount: 5 }
  ])(req, res, (err) => {
    if (err) return next(err);

    const mergedBody = { ...req.body };
    if (req.files) {
      if (req.files['image'] && req.files['image'][0]) {
        mergedBody.imageUrl = getUploadedImageUrl(req.files['image'][0]);
      }
      if (req.files['canvasSketchImage'] && req.files['canvasSketchImage'][0]) {
        mergedBody.canvasSketchImageUrl = getUploadedImageUrl(req.files['canvasSketchImage'][0]);
      }
      
      // Resolve images array placeholders
      const uploadedUrls = (req.files['images'] || []).map(file => getUploadedImageUrl(file));
      let fileIndex = 0;
      let bodyImages = [];
      if (mergedBody.images) {
        bodyImages = Array.isArray(mergedBody.images) ? mergedBody.images : [mergedBody.images];
      }
      const finalImages = bodyImages.map(img => {
        if (img.startsWith('file_')) {
          const url = uploadedUrls[fileIndex];
          fileIndex++;
          return url;
        }
        return img;
      }).filter(Boolean);
      mergedBody.images = finalImages.length === 0 ? (uploadedUrls.length > 0 ? uploadedUrls : mergedBody.images) : finalImages;
    }

    if (mergedBody.variants && typeof mergedBody.variants === 'string') {
      try {
        mergedBody.variants = JSON.parse(mergedBody.variants);
      } catch (e) {
        delete mergedBody.variants;
      }
    }

    normalizeProductAttributes(mergedBody);
    const { error } = productUpdateSchema.validate(mergedBody, { abortEarly: false, stripUnknown: true });
    if (error) return res.status(400).json({ message: 'Validation error', details: error.details.map(d => d.message) });
    req.body = mergedBody;
    next();
  });
}, async (req, res, next) => {
  try {
    const updates = { ...req.body };
    if (updates.imageUrl) {
      updates.imageUrl = await normalizeProductImage(updates.imageUrl);
    }
    if (updates.canvasSketchImageUrl) {
      updates.canvasSketchImageUrl = await normalizeProductImage(updates.canvasSketchImageUrl);
    }
    if (updates.price) updates.price = Number(updates.price);
    if (updates.printPrice !== undefined) updates.printPrice = Number(updates.printPrice);
    if (updates.canvasSketchPrice !== undefined) updates.canvasSketchPrice = Number(updates.canvasSketchPrice);
    const existing = await Product.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Product not found' });
    const inventory = normalizeInventory(
      updates.type || existing.type,
      updates.stockQuantity ?? existing.stockQuantity,
      updates.variants ?? existing.variants
    );
    updates.stockQuantity = inventory.stockQuantity;
    updates.variants = inventory.variants;
    updates.inventoryStatus = inventory.inventoryStatus;

    const p = await Product.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
    if (!p) return res.status(404).json({ message: 'Product not found' });
    res.json(p);
  } catch (err) {
    next(err);
  }
});

// Admins can update any listing; artists can update inventory for their own listing.
router.patch('/:id/inventory', authMiddleware, async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const currentArtist = req.user.role === 'admin' ? null : await getArtistForUser(req.user._id);
    const ownsProduct = String(product.artistUserId || '') === String(req.user._id)
      || (currentArtist && String(product.artistId || '') === String(currentArtist._id));
    if (req.user.role !== 'admin' && !ownsProduct) {
      return res.status(403).json({ message: 'Not allowed to update this inventory' });
    }

    const requestedVariants = Array.isArray(req.body.variants) ? req.body.variants : [];
    const variants = product.variants.map((variant) => {
      const requested = requestedVariants.find((candidate) => (
        (candidate._id && String(candidate._id) === String(variant._id))
        || (candidate.category === variant.category && String(candidate.size || '') === String(variant.size || ''))
      ));
      return {
        ...variant.toObject(),
        stockQuantity: requested?.stockQuantity ?? variant.stockQuantity,
      };
    });
    const inventory = normalizeInventory(
      product.type,
      req.body.stockQuantity ?? product.stockQuantity,
      variants
    );
    product.stockQuantity = req.body.soldOut ? 0 : inventory.stockQuantity;
    product.variants = req.body.soldOut
      ? inventory.variants.map((variant) => ({ ...variant, stockQuantity: 0 }))
      : inventory.variants;
    product.inventoryStatus = req.body.soldOut ? 'sold' : inventory.inventoryStatus;
    // Sold listings remain visible in the shop with a sold-out treatment.
    product.isActive = true;
    await product.save();
    return res.json(product);
  } catch (error) {
    return next(error);
  }
});

// PATCH /api/products/:id/approval (admin only)
router.patch('/:id/approval', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const { approvalStatus } = req.body;
    if (!['approved', 'pending', 'rejected'].includes(approvalStatus)) {
      return res.status(400).json({ message: 'Invalid approval status' });
    }

    const previousProduct = await Product.findById(req.params.id);
    const product = await Product.findByIdAndUpdate(
      req.params.id,
      { approvalStatus },
      { new: true }
    );

    if (!product) return res.status(404).json({ message: 'Product not found' });

    if (previousProduct?.approvalStatus !== approvalStatus && product.artistUserId) {
      const statusMessageMap = {
        approved: `${product.title} was approved and is visible to shoppers.`,
        pending: `${product.title} is back in review.`,
        rejected: `${product.title} was rejected. Please review it and update the listing.`,
      };

      await notifyUsers([product.artistUserId], {
        type: 'product_approval_updated',
        title: `Product ${approvalStatus}`,
        message: statusMessageMap[approvalStatus],
        link: '/artist-dashboard',
        metadata: { productId: product._id, approvalStatus },
      });
    }

    res.json(product);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/products/:id (admin only) - hard delete
router.delete('/:id', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const p = await Product.findByIdAndDelete(req.params.id);
    if (!p) return res.status(404).json({ message: 'Product not found' });
    res.json({ message: 'Product deleted permanently' });
  } catch (err) {
    next(err);
  }
});

export default router;
