import express from 'express';
import Artist from '../models/Artist.js';
import User from '../models/User.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import Wallet from '../models/Wallet.js';
import WalletTransaction from '../models/WalletTransaction.js';
import { sendAdminPayoutRequestNotification } from '../utils/email.js';
import { authMiddleware } from '../middleware/auth.js';
import { artistMiddleware } from '../middleware/artist.js';
import { validate } from '../middleware/validate.js';
import { artistProductSchema, artistProfileUpdateSchema, payoutAccountSchema, walletWithdrawalSchema } from '../validation/schemas.js';
import { notifyRole, notifyUsers } from '../utils/notifications.js';
import { getUploadedImageUrl, createUploadParser } from '../utils/upload.js';
import { encryptPayoutValue, payoutAccountView } from '../utils/payoutAccount.js';
import { normalizeInventory } from '../utils/inventory.js';

const router = express.Router();
const MIN_PAYOUT_AMOUNT = Number(process.env.MIN_PAYOUT_AMOUNT || 100);

async function getArtistForUser(userId) {
  return Artist.findOne({ userId, isActive: true });
}
const attributeFields = ['colors', 'subjects', 'moods', 'tags'];
function normalizeProductAttributes(body) {
  attributeFields.forEach((field) => {
    if (body[field] === undefined) return;
    let values = body[field];
    if (typeof values === 'string') {
      try { values = JSON.parse(values); } catch (error) { values = values.split(','); }
    }
    if (!Array.isArray(values)) return;
    const seen = new Set();
    body[field] = values.reduce((result, item) => {
      const value = String(item).trim();
      const normalized = value.toLowerCase();
      if (value && !seen.has(normalized)) {
        seen.add(normalized);
        result.push(field === 'tags' ? normalized : value);
      }
      return result;
    }, []);
  });
  return body;
}

function artistWalletView(artist) {
  const value = artist.toObject();
  delete value.paymentDetails;
  delete value.address;
  value.payoutAccount = payoutAccountView(artist.payoutAccount);
  return value;
}

router.get('/dashboard', authMiddleware, artistMiddleware, async (req, res, next) => {
  try {
    const artist = await getArtistForUser(req.user._id);
    if (!artist) return res.status(404).json({ message: 'Artist profile not found' });

    const [products, recentOrders, walletTransactions] = await Promise.all([
      Product.find({ artistId: artist._id }).sort({ createdAt: -1 }),
      Order.find({ 'items.artistId': artist._id, status: { $in: ['succeeded', 'shipped', 'delivered'] } }).sort({ createdAt: -1 }).limit(10),
      WalletTransaction.find({ artist: artist._id }).sort({ createdAt: -1 }).limit(20),
    ]);

    const approvedProducts = products.filter((product) => product.approvalStatus === 'approved').length;
    const pendingProducts = products.filter((product) => product.approvalStatus === 'pending').length;
    const grossSales = walletTransactions
      .filter((item) => item.type === 'sale_credit')
      .reduce((sum, item) => sum + item.amount + item.commissionAmount, 0);

    res.json({
      artist: artistWalletView(artist),
      stats: {
        totalProducts: products.length,
        approvedProducts,
        pendingProducts,
        recentOrders: recentOrders.length,
        walletBalance: artist.walletBalance,
        lifetimeEarnings: artist.lifetimeEarnings,
        totalWithdrawn: artist.totalWithdrawn,
        grossSales,
      },
      products,
      recentOrders,
      walletTransactions,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/profile', authMiddleware, artistMiddleware, async (req, res, next) => {
  try {
    const artist = await getArtistForUser(req.user._id);
    if (!artist) return res.status(404).json({ message: 'Artist profile not found' });
    const profile = artist.toObject();
    delete profile.paymentDetails;
    profile.payoutAccount = payoutAccountView(artist.payoutAccount);
    res.json(profile);
  } catch (err) {
    next(err);
  }
});

router.put('/profile', authMiddleware, artistMiddleware, async (req, res, next) => {
  try {
    const artist = await getArtistForUser(req.user._id);
    if (!artist) return res.status(404).json({ message: 'Artist profile not found' });

    const { error } = artistProfileUpdateSchema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) return res.status(400).json({ message: 'Validation error', details: error.details.map((detail) => detail.message) });

    // Strictly remove protected fields to prevent tampering
    const protectedFields = ['email', 'walletBalance', 'lifetimeEarnings', 'totalWithdrawn', 'commissionRate', 'userId', 'isActive', '_id'];
    const updates = { ...req.body };
    protectedFields.forEach((field) => delete updates[field]);

    // Allow only specific fields to be updated
    const allowedUpdates = ['artistName', 'penName', 'bio', 'artistStatement', 'location', 'artCategories', 'artStyles', 'mediums', 'profileImage', 'socialLinks', 'address'];
    const filteredUpdates = {};
    allowedUpdates.forEach((field) => {
      if (updates[field] !== undefined) {
        filteredUpdates[field] = updates[field];
      }
    });

    // Handle socialLinks nested object
    if (updates.socialLinks) {
      filteredUpdates.socialLinks = {
        website: updates.socialLinks.website ?? artist.socialLinks?.website,
        instagram: updates.socialLinks.instagram ?? artist.socialLinks?.instagram,
        twitter: updates.socialLinks.twitter ?? artist.socialLinks?.twitter,
        facebook: updates.socialLinks.facebook ?? artist.socialLinks?.facebook,
        youtube: updates.socialLinks.youtube ?? artist.socialLinks?.youtube,
      };
    }

    const updatedArtist = await Artist.findByIdAndUpdate(
      artist._id,
      { $set: filteredUpdates },
      { new: true, runValidators: true }
    );

    if (req.body.phone !== undefined) {
      await User.findByIdAndUpdate(req.user._id, { phone: req.body.phone });
    }

    res.json(updatedArtist);
  } catch (err) {
    next(err);
  }
});

router.get('/products', authMiddleware, artistMiddleware, async (req, res, next) => {
  try {
    const artist = await getArtistForUser(req.user._id);
    if (!artist) return res.status(404).json({ message: 'Artist profile not found' });

    const products = await Product.find({ artistId: artist._id }).sort({ createdAt: -1 });
    res.json(products);
  } catch (err) {
    next(err);
  }
});

router.post('/products', authMiddleware, artistMiddleware, (req, res, next) => {
  createUploadParser({
    folder: 'artopus/artist-submissions',
    fileSizeLimit: 4 * 1024 * 1024,
    transformation: [{ width: 1400, height: 1400, crop: 'limit', quality: 'auto', fetch_format: 'auto' }]
  }).fields([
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
      mergedBody.images = finalImages.length === 0 ? uploadedUrls : finalImages;
      if (mergedBody.images.length > 0) {
        mergedBody.imageUrl = mergedBody.images[0];
      }
    }

    if (mergedBody.variants && typeof mergedBody.variants === 'string') {
      try {
        mergedBody.variants = JSON.parse(mergedBody.variants);
      } catch (e) {
        mergedBody.variants = [];
      }
    }

      req.body = normalizeProductAttributes(mergedBody);
    next();
  });
}, (req, res, next) => {
  const { error } = artistProductSchema.validate(req.body, { abortEarly: false, stripUnknown: true });
  if (error) return res.status(400).json({ message: 'Validation error', details: error.details.map((detail) => detail.message) });
  next();
}, async (req, res, next) => {
  try {
    const artist = await getArtistForUser(req.user._id);
    if (!artist) return res.status(404).json({ message: 'Artist profile not found' });

    const inventory = normalizeInventory(req.body.type, req.body.stockQuantity, req.body.variants || []);
    const product = await Product.create({
      ...req.body,
      price: Number(req.body.price),
      printPrice: Number(req.body.printPrice || 0),
      canvasSketchPrice: Number(req.body.canvasSketchPrice || 0),
      outlineSketchPrice: Number(req.body.outlineSketchPrice || 0),
      coloringPrice: Number(req.body.coloringPrice || 0),
      stockQuantity: inventory.stockQuantity,
      variants: inventory.variants,
      inventoryStatus: inventory.inventoryStatus,
      artistId: artist._id,
      artistUserId: req.user._id,
      artistName: artist.artistName,
      artistEmail: artist.email,
      approvalStatus: 'pending',
      images: req.body.images || [],
    });

    await Promise.all([
      notifyUsers([req.user._id], {
        type: 'product_submitted',
        title: 'Product submitted',
        message: `${product.title} was submitted for admin review.`,
        link: '/artist-dashboard',
        metadata: { productId: product._id, approvalStatus: product.approvalStatus },
      }),
      notifyRole('admin', {
        type: 'product_submission_received',
        title: 'New artist product submission',
        message: `${artist.artistName} submitted ${product.title} for approval.`,
        link: '/admin',
        metadata: { productId: product._id, artistId: artist._id },
      }),
    ]);

    res.status(201).json(product);
  } catch (err) {
    next(err);
  }
});

router.put('/products/:id', authMiddleware, artistMiddleware, (req, res, next) => {
  createUploadParser({
    folder: 'artopus/artist-submissions',
    fileSizeLimit: 4 * 1024 * 1024,
    transformation: [{ width: 1400, height: 1400, crop: 'limit', quality: 'auto', fetch_format: 'auto' }]
  }).fields([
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
      if (mergedBody.images && mergedBody.images.length > 0) {
        mergedBody.imageUrl = mergedBody.images[0];
      }
    }

    if (mergedBody.variants && typeof mergedBody.variants === 'string') {
      try {
        mergedBody.variants = JSON.parse(mergedBody.variants);
      } catch (e) {
        mergedBody.variants = [];
      }
    }

    req.body = normalizeProductAttributes(mergedBody);
    next();
  });
}, (req, res, next) => {
  const { error } = artistProductSchema.validate(req.body, { abortEarly: false, stripUnknown: true });
  if (error) return res.status(400).json({ message: 'Validation error', details: error.details.map((detail) => detail.message) });
  next();
}, async (req, res, next) => {
  try {
    const artist = await getArtistForUser(req.user._id);
    if (!artist) return res.status(404).json({ message: 'Artist profile not found' });

    const product = await Product.findOne({ _id: req.params.id, artistId: artist._id });
    if (!product) return res.status(404).json({ message: 'Product not found or access denied' });

    const inventory = normalizeInventory(req.body.type, req.body.stockQuantity, req.body.variants || []);
    const updates = {
      ...req.body,
      price: Number(req.body.price),
      printPrice: Number(req.body.printPrice || 0),
      canvasSketchPrice: Number(req.body.canvasSketchPrice || 0),
      outlineSketchPrice: Number(req.body.outlineSketchPrice || 0),
      coloringPrice: Number(req.body.coloringPrice || 0),
      stockQuantity: inventory.stockQuantity,
      variants: inventory.variants,
      inventoryStatus: inventory.inventoryStatus,
      images: req.body.images || [],
      approvalStatus: 'pending', // Re-verify upon edits
    };

    const updated = await Product.findByIdAndUpdate(req.params.id, updates, { new: true });

    await notifyRole('admin', {
      type: 'product_submission_received',
      title: 'Artist updated product submission',
      message: `${artist.artistName} updated ${updated.title}. Approval pending.`,
      link: '/admin',
      metadata: { productId: updated._id, artistId: artist._id },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get('/payout-account', authMiddleware, artistMiddleware, async (req, res, next) => {
  try {
    const artist = await getArtistForUser(req.user._id);
    if (!artist) return res.status(404).json({ message: 'Artist profile not found' });
    res.json({ payoutAccount: payoutAccountView(artist.payoutAccount) });
  } catch (err) {
    next(err);
  }
});

router.put('/payout-account', authMiddleware, artistMiddleware, async (req, res, next) => {
  try {
    const artist = await getArtistForUser(req.user._id);
    if (!artist) return res.status(404).json({ message: 'Artist profile not found' });
    const { error, value } = payoutAccountSchema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) return res.status(400).json({ message: 'Invalid payout account details', details: error.details.map((detail) => detail.message) });

    artist.payoutAccount = {
      accountHolderName: value.accountHolderName,
      accountNumberEncrypted: encryptPayoutValue(value.accountNumber),
      accountNumberLast4: value.accountNumber.slice(-4),
      ifscCode: value.ifscCode,
      bankName: value.bankName,
      accountType: value.accountType,
      upiId: value.upiId || '',
      verificationStatus: 'pending',
      verificationReason: undefined,
      updatedAt: new Date(),
    };
    await artist.save();
    await notifyUsers([req.user._id], {
      type: 'payout_account_added',
      title: 'Payout account saved',
      message: 'Your payout account is pending verification.',
      link: '/artist-earnings',
    });
    res.json({ payoutAccount: payoutAccountView(artist.payoutAccount) });
  } catch (err) {
    next(err);
  }
});

router.delete('/payout-account', authMiddleware, artistMiddleware, async (req, res, next) => {
  try {
    const artist = await getArtistForUser(req.user._id);
    if (!artist) return res.status(404).json({ message: 'Artist profile not found' });
    const pendingPayout = await WalletTransaction.exists({ artist: artist._id, type: 'withdrawal_request', status: 'pending' });
    if (pendingPayout) return res.status(409).json({ message: 'Cannot remove the payout account while a payout is pending' });
    artist.payoutAccount = undefined;
    await artist.save();
    res.json({ message: 'Payout account removed' });
  } catch (err) {
    next(err);
  }
});

router.get('/wallet', authMiddleware, artistMiddleware, async (req, res, next) => {
  try {
    const artist = await getArtistForUser(req.user._id);
    if (!artist) return res.status(404).json({ message: 'Artist profile not found' });

    const [wallet, transactions] = await Promise.all([
      Wallet.findOne({ artist: artist._id }),
      WalletTransaction.find({ artist: artist._id }).sort({ createdAt: -1 }).populate('order', '_id status'),
    ]);

    res.json({
      artist: artistWalletView(artist),
      wallet,
      transactions,
      payoutAccount: payoutAccountView(artist.payoutAccount),
      minimumPayoutAmount: MIN_PAYOUT_AMOUNT,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/wallet/withdrawals', authMiddleware, artistMiddleware, validate(walletWithdrawalSchema), async (req, res, next) => {
  try {
    const artist = await getArtistForUser(req.user._id);
    if (!artist) return res.status(404).json({ message: 'Artist profile not found' });
    if (!artist.payoutAccount) return res.status(400).json({ message: 'Add a payout account before requesting a withdrawal.', code: 'PAYOUT_ACCOUNT_MISSING' });
    if (artist.payoutAccount.verificationStatus !== 'verified') return res.status(400).json({ message: 'Your payout account must be verified before requesting a payout.', code: 'PAYOUT_ACCOUNT_UNVERIFIED' });
    if (req.body.amount < MIN_PAYOUT_AMOUNT) return res.status(400).json({ message: `The minimum payout amount is ₹${MIN_PAYOUT_AMOUNT}.`, code: 'PAYOUT_BELOW_MINIMUM' });
    const pendingPayout = await WalletTransaction.exists({ artist: artist._id, type: 'withdrawal_request', status: 'pending' });
    if (pendingPayout) return res.status(409).json({ message: 'You already have a pending payout request.', code: 'PAYOUT_ALREADY_PENDING' });
    if (req.body.amount > artist.walletBalance) {
      return res.status(400).json({ message: 'Withdrawal amount exceeds wallet balance' });
    }

    artist.walletBalance = Number((artist.walletBalance - req.body.amount).toFixed(2));
    await artist.save();

    const wallet = await Wallet.findOne({ artist: artist._id });
    if (wallet) {
      wallet.balance = Number((wallet.balance - req.body.amount).toFixed(2));
      await wallet.save();
    }

    const transaction = await WalletTransaction.create({
      artist: artist._id,
      amount: req.body.amount,
      type: 'withdrawal_request',
      status: 'pending',
      note: req.body.note || 'Artist withdrawal request',
      metadata: {
        requestedBy: req.user._id,
        payoutStatus: 'requested',
        payoutAccountLast4: artist.payoutAccount.accountNumberLast4,
        payoutAccountUpdatedAt: artist.payoutAccount.updatedAt,
      },
    });

    // Send email notification to admin
    await sendAdminPayoutRequestNotification(artist, req.body.amount, req.body.note);
    await Promise.all([
      notifyUsers([req.user._id], {
        type: 'withdrawal_requested',
        title: 'Payout request submitted',
        message: `Your payout request for $${Number(req.body.amount).toFixed(2)} is pending admin review.`,
        link: '/artist-dashboard',
        metadata: { transactionId: transaction._id, amount: req.body.amount },
      }),
      notifyRole('admin', {
        type: 'withdrawal_request_received',
        title: 'New payout request',
        message: `${artist.artistName} requested a payout of $${Number(req.body.amount).toFixed(2)}.`,
        link: '/admin',
        metadata: { transactionId: transaction._id, artistId: artist._id, amount: req.body.amount },
      }),
    ]);

    res.status(201).json(transaction);
  } catch (err) {
    next(err);
  }
});

export default router;
