import express from 'express';
import User from '../models/User.js';
import Artist from '../models/Artist.js';
import WalletTransaction from '../models/WalletTransaction.js';
import Wallet from '../models/Wallet.js';
import { payoutAccountView } from '../utils/payoutAccount.js';
import { authMiddleware } from '../middleware/auth.js';
import { adminMiddleware } from '../middleware/admin.js';
import bcrypt from 'bcryptjs';
import { payoutDecisionSchema, registerSchema } from '../validation/schemas.js';
import { validate } from '../middleware/validate.js';
import { notifyUsers } from '../utils/notifications.js';
import { isArtistRoleEnabled } from '../config/features.js';

const router = express.Router();

router.get('/artists', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const artists = await Artist.find({ isActive: true });
    res.json(artists.map((artist) => ({
      _id: artist._id,
      artistName: artist.artistName,
      email: artist.email,
      walletBalance: artist.walletBalance,
      lifetimeEarnings: artist.lifetimeEarnings,
      totalWithdrawn: artist.totalWithdrawn,
      payoutAccount: payoutAccountView(artist.payoutAccount),
    })));
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/users - Get all users (admin only)
router.get('/users', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const users = await User.find({}, '-password'); // Exclude password field
    res.json(users);
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/users - Create new admin (admin only)
router.post('/users', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const { error } = registerSchema.validate(req.body);
    if (error) return res.status(400).json({ message: 'Validation error', details: error.details.map(d => d.message) });

    const { name, email, password } = req.body;

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) return res.status(400).json({ message: 'User already exists' });

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Create admin user
    const user = new User({
      name,
      email,
      password: hashedPassword,
      role: 'admin'
    });

    await user.save();
    const { password: _, ...userWithoutPassword } = user.toObject();
    res.status(201).json(userWithoutPassword);
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/users/:id - Update user role (admin only)
router.put('/users/:id', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const { role } = req.body;
    if (!['admin', 'customer', 'artist'].includes(role)) {
      return res.status(400).json({ message: 'Invalid role' });
    }
    if (role === 'artist' && !isArtistRoleEnabled()) {
      return res.status(503).json({
        message: 'Artist access is temporarily unavailable.',
        code: 'ARTIST_ROLE_DISABLED',
      });
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      { role },
      { new: true, select: '-password' }
    );

    if (!user) return res.status(404).json({ message: 'User not found' });

    res.json(user);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/users/:id - Delete user (admin only)
router.delete('/users/:id', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    // Prevent deleting the last admin
    if (user.role === 'admin') {
      const adminCount = await User.countDocuments({ role: 'admin' });
      if (adminCount <= 1) {
        return res.status(400).json({ message: 'Cannot delete the last admin' });
      }
    }

    await User.findByIdAndDelete(req.params.id);
    res.json({ message: 'User deleted successfully' });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/withdrawals - List artist withdrawal requests
router.get('/payout-accounts', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const artists = await Artist.find({ isActive: true, payoutAccount: { $exists: true } }).select('artistName payoutAccount');
    res.json(artists.map((artist) => ({ _id: artist._id, artistName: artist.artistName, payoutAccount: payoutAccountView(artist.payoutAccount) })));
  } catch (err) {
    next(err);
  }
});

router.get('/withdrawals', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const withdrawals = await WalletTransaction.find({
      type: { $in: ['withdrawal_request', 'withdrawal_paid'] },
    })
      .sort({ createdAt: -1 })
      .populate('artist', 'artistName walletBalance totalWithdrawn payoutAccount')
      .populate('order', '_id');

    res.json(withdrawals.map((withdrawal) => {
      const item = withdrawal.toObject();
      if (item.artist) item.artist.payoutAccount = payoutAccountView(item.artist.payoutAccount);
      return item;
    }));
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/artists/:id/payout-account/verification
router.patch('/artists/:id/payout-account/verification', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const allowedStatuses = ['pending', 'verified', 'failed', 'disabled'];
    const { status, reason } = req.body;
    if (!allowedStatuses.includes(status)) return res.status(400).json({ message: 'Invalid payout verification status' });
    const artist = await Artist.findOne({ _id: req.params.id, isActive: true });
    if (!artist || !artist.payoutAccount) return res.status(404).json({ message: 'Payout account not found' });
    artist.payoutAccount.verificationStatus = status;
    artist.payoutAccount.verificationReason = reason || undefined;
    await artist.save();
    if (artist.userId) {
      await notifyUsers([artist.userId], {
        type: `payout_account_${status}`,
        title: `Payout account ${status}`,
        message: status === 'verified' ? 'Your payout account has been verified.' : `Your payout account verification is ${status}.`,
        link: '/artist-earnings',
      });
    }
    res.json({ payoutAccount: payoutAccountView(artist.payoutAccount) });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/artists/:id/payout
router.post('/artists/:id/payout', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const artist = await Artist.findById(req.params.id);
    if (!artist || !artist.isActive) {
      return res.status(404).json({ message: 'Artist not found' });
    }
    if (!artist.payoutAccount || artist.payoutAccount.verificationStatus !== 'verified') {
      return res.status(400).json({ message: 'Artist payout account is not verified' });
    }

    const payoutAmount = Number(artist.walletBalance || 0);
    if (payoutAmount <= 0) {
      return res.status(400).json({ message: 'Artist wallet balance is already zero' });
    }

    artist.walletBalance = 0;
    artist.totalWithdrawn = Number((artist.totalWithdrawn + payoutAmount).toFixed(2));
    await artist.save();

    await Wallet.findOneAndUpdate(
      { artist: artist._id },
      { $set: { balance: 0 } }
    );

    const transaction = await WalletTransaction.create({
      artist: artist._id,
      amount: payoutAmount,
      type: 'withdrawal_paid',
      status: 'completed',
      note: 'Payment Success',
      metadata: {
        paymentStatus: 'Payment Success',
        processedBy: req.user._id,
        processedAt: new Date(),
        source: 'admin_artist_payout',
      },
    });

    const populated = await WalletTransaction.findById(transaction._id)
      .populate('artist', 'artistName walletBalance totalWithdrawn');

    if (artist.userId) {
      await notifyUsers([artist.userId], {
        type: 'payout_completed',
        title: 'Payout completed',
        message: `A payout of $${payoutAmount.toFixed(2)} has been processed for your artist account.`,
        link: '/artist-dashboard',
        metadata: { transactionId: transaction._id, artistId: artist._id, amount: payoutAmount },
      });
    }

    res.status(201).json({
      message: 'Artist payout completed successfully',
      transaction: populated,
      artist: {
        _id: artist._id,
        artistName: artist.artistName,
        walletBalance: artist.walletBalance,
        totalWithdrawn: artist.totalWithdrawn,
        payoutAccount: payoutAccountView(artist.payoutAccount),
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/withdrawals/:id/approve
router.post('/withdrawals/:id/approve', authMiddleware, adminMiddleware, validate(payoutDecisionSchema), async (req, res, next) => {
  try {
    const transaction = await WalletTransaction.findById(req.params.id);
    if (!transaction || transaction.type !== 'withdrawal_request') {
      return res.status(404).json({ message: 'Withdrawal request not found' });
    }
    if (transaction.status !== 'pending') {
      return res.status(400).json({ message: 'Withdrawal request already processed' });
    }

    const artist = await Artist.findById(transaction.artist);
    if (!artist) return res.status(404).json({ message: 'Artist not found' });
    if (!artist.payoutAccount || artist.payoutAccount.verificationStatus !== 'verified') {
      return res.status(400).json({ message: 'Artist payout account is not verified' });
    }

    transaction.type = 'withdrawal_paid';
    transaction.status = 'completed';
    transaction.note = req.body.note || transaction.note || 'Withdrawal approved by admin';
    transaction.metadata = {
      ...transaction.metadata,
      processedBy: req.user._id,
      processedAt: new Date(),
    };
    await transaction.save();

    artist.totalWithdrawn = Number((artist.totalWithdrawn + transaction.amount).toFixed(2));
    await artist.save();

    if (artist.userId) {
      await notifyUsers([artist.userId], {
        type: 'withdrawal_approved',
        title: 'Payout request approved',
        message: `Your payout request for $${transaction.amount.toFixed(2)} has been approved.`,
        link: '/artist-dashboard',
        metadata: { transactionId: transaction._id, artistId: artist._id, amount: transaction.amount },
      });
    }

    const populated = await WalletTransaction.findById(transaction._id).populate('artist', 'artistName walletBalance totalWithdrawn');
    res.json(populated);
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/withdrawals/:id/reject
router.post('/withdrawals/:id/reject', authMiddleware, adminMiddleware, validate(payoutDecisionSchema), async (req, res, next) => {
  try {
    const transaction = await WalletTransaction.findById(req.params.id);
    if (!transaction || transaction.type !== 'withdrawal_request') {
      return res.status(404).json({ message: 'Withdrawal request not found' });
    }
    if (transaction.status !== 'pending') {
      return res.status(400).json({ message: 'Withdrawal request already processed' });
    }

    const artist = await Artist.findById(transaction.artist);
    if (!artist) return res.status(404).json({ message: 'Artist not found' });

    artist.walletBalance = Number((artist.walletBalance + transaction.amount).toFixed(2));
    await artist.save();

    await Wallet.findOneAndUpdate(
      { artist: artist._id },
      { $inc: { balance: transaction.amount } }
    );

    transaction.status = 'rejected';
    transaction.note = req.body.note || 'Withdrawal rejected by admin';
    transaction.metadata = {
      ...transaction.metadata,
      processedBy: req.user._id,
      processedAt: new Date(),
    };
    await transaction.save();

    if (artist.userId) {
      await notifyUsers([artist.userId], {
        type: 'withdrawal_rejected',
        title: 'Payout request rejected',
        message: `Your payout request for $${transaction.amount.toFixed(2)} was rejected and the amount was returned to your wallet.`,
        link: '/artist-dashboard',
        metadata: { transactionId: transaction._id, artistId: artist._id, amount: transaction.amount },
      });
    }

    const populated = await WalletTransaction.findById(transaction._id).populate('artist', 'artistName walletBalance totalWithdrawn');
    res.json(populated);
  } catch (err) {
    next(err);
  }
});

export default router;
