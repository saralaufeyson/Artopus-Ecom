import { createHash } from 'node:crypto';
import express from 'express';
import Stripe from 'stripe';
import mongoose from 'mongoose';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Artist from '../models/Artist.js';
import User from '../models/User.js';
import WalletTransaction from '../models/WalletTransaction.js';
import Wallet from '../models/Wallet.js';
import CouponUsage from '../models/CouponUsage.js';
import { authMiddleware } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { validateCoupon, recordCouponUsage } from '../utils/coupon.js';
import { createIntentSchema } from '../validation/schemas.js';
import { emailService } from '../utils/emailService.js';
import { getCommercePolicy, money, policyError, purchasedOptionPolicy, SHIPPING_PAISE, validateShippingAddress } from '../utils/commercePolicy.js';
import { calculateTax } from '../utils/tax.js';
import { sendSMS } from '../utils/sms.js';
import {
  createPhonePePaymentUrl,
  extractPhonePeRedirectUrl,
  fetchPhonePeOrderStatus,
  isPhonePeConfigured,
  mapPhonePeStateToOrderStatus,
  extractPhonePeState,
  validatePhonePeCallback,
} from '../utils/phonepe.js';
import { notifyRole, notifyUsers } from '../utils/notifications.js';
import { getAvailableStock, getPrintSize, getVariantForOption, hasAnyStock, isOriginalOption } from '../utils/inventory.js';

const router = express.Router();

let stripe = null;
if (process.env.STRIPE_SECRET_KEY) stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

// In test environment use a lightweight stub to avoid calling external Stripe API.
if (process.env.NODE_ENV === 'test') {
  let piCounter = 0;
  stripe = {
    paymentIntents: {
      create: async () => {
        piCounter += 1;
        return { id: `pi_test_${piCounter}_${Date.now()}`, client_secret: `cs_test_${piCounter}` };
      },
    },
    webhooks: {
      constructEvent: (body) => JSON.parse(body),
    },
  };
}

export function setStripeForTests(obj) {
  if (process.env.NODE_ENV !== 'test') throw new Error('Test-only Stripe override');
  stripe = obj;
}

const PAID_STATUSES = ['succeeded', 'shipped', 'delivered'];

function isMockPaymentEnabled() {
  return process.env.ENABLE_MOCK_PAYMENTS === 'true'
    && ['development', 'test'].includes(process.env.NODE_ENV);
}

function matchesPaymentAmount(order, amount) {
  return Number.isSafeInteger(amount) && amount >= 0
    && amount === Math.round(order.totalAmount * 100);
}

async function markPaymentFailed(orderId) {
  const order = await Order.findOneAndUpdate(
    { _id: orderId, status: 'created', paymentProcessing: { $ne: true } },
    { $set: { status: 'failed' }, $push: { statusHistory: { status: 'failed', note: 'Payment unsuccessful' } } },
    { new: true }
  );
  if (order) await releaseOriginalReservations(order._id);
  return order || Order.findById(orderId);
}

function getReservationDurationMs() {
  const seconds = Number(process.env.CHECKOUT_RESERVATION_DURATION_SECONDS || 1200);
  return (Number.isFinite(seconds) && seconds > 0 ? seconds : 1200) * 1000;
}

function isOriginalPurchase(product, item) {
  return product.type === 'original-artwork'
    && (!item.buyerOption || ['original', 'painting'].includes(item.buyerOption));
}

async function releaseOriginalReservations(orderId, productIds = null) {
  const filter = { inventoryStatus: 'reserved', reservedBy: orderId };
  if (productIds) filter._id = { $in: productIds };
  await Product.updateMany(filter, {
    $set: { inventoryStatus: 'available' },
    $unset: { reservedBy: 1, reservationExpiresAt: 1 },
  });
}

async function reserveOriginals(order) {
  const reservedProductIds = [];
  const expiresAt = new Date(Date.now() + getReservationDurationMs());

  for (const item of order.items) {
    const product = await Product.findById(item.productId).select('type');
    if (!product || !isOriginalPurchase(product, item)) continue;

    const reserved = await Product.findOneAndUpdate(
      {
        _id: item.productId,
        stockQuantity: { $gte: item.quantity },
        $or: [
          { inventoryStatus: { $in: ['available', null] } },
          { inventoryStatus: 'reserved', reservationExpiresAt: { $lte: new Date() } },
        ],
      },
      { $set: { inventoryStatus: 'reserved', reservedBy: order._id, reservationExpiresAt: expiresAt } },
      { new: true }
    );

    if (!reserved) {
      await releaseOriginalReservations(order._id, reservedProductIds);
      return false;
    }
    reservedProductIds.push(item.productId);
  }
  return true;
}

function resolveBuyerOption(product, buyerOption = 'painting') {
  if (buyerOption === 'outline-sketch') {
    return {
      label: 'Outline Sketch',
      unitPrice: Number(product.outlineSketchPrice || product.price),
    };
  }

  if (buyerOption === 'colored-version') {
    return {
      label: 'Colored Version',
      unitPrice: Number(product.coloringPrice || product.price),
    };
  }

  if (buyerOption === 'canvas-sketch') {
    return {
      label: 'Canvas Sketch',
      unitPrice: Number(product.canvasSketchPrice || product.price),
    };
  }

  if (buyerOption.startsWith('print-') || buyerOption === 'print') {
    const size = buyerOption.startsWith('print-') ? buyerOption.split('-')[1].toUpperCase() : '';
    if (product.variants && product.variants.length > 0) {
      const match = product.variants.find(v => v.category === 'Print on Demand' && (!size || v.size.toUpperCase() === size));
      if (match) {
        return {
          label: size ? `${size} Print` : 'Print',
          unitPrice: Number(match.price),
        };
      }
    }
    return {
      label: size ? `${size} Print` : 'Print',
      unitPrice: Number(product.printPrice || product.price),
    };
  }

  if (buyerOption === 'original' || buyerOption === 'painting') {
    if (product.variants && product.variants.length > 0) {
      const match = product.variants.find(v => v.category === 'Original');
      if (match && match.price !== null && match.price !== undefined) {
        return {
          label: 'Original Painting',
          unitPrice: Number(match.price || product.price),
        };
      }
    }
    return {
      label: 'Original Painting',
      unitPrice: Number(product.price),
    };
  }

  return {
    label: 'Original Painting',
    unitPrice: Number(product.price),
  };
}

async function sendArtistNotifications(order) {
  const artistIds = order.items.map((item) => item.artistId).filter(Boolean);
  const artists = artistIds.length
    ? await Artist.find({ _id: { $in: artistIds } }).select('email')
    : [];
  const artistEmailById = new Map(artists.map((artist) => [String(artist._id), artist.email]));
  const itemsByArtistEmail = new Map();
  for (const item of order.items) {
    const recipient = item.artistEmail || artistEmailById.get(String(item.artistId || ''));
    if (!recipient) continue;
    const email = recipient.toLowerCase();
    itemsByArtistEmail.set(email, [...(itemsByArtistEmail.get(email) || []), item]);
  }

  const adminUsers = await User.find({ role: 'admin' }).select('email');
  const adminEmails = new Set(adminUsers.map((user) => user.email).filter(Boolean));
  if (process.env.ADMIN_EMAIL) adminEmails.add(process.env.ADMIN_EMAIL);

  await Promise.allSettled([
    ...[...itemsByArtistEmail.entries()].map(([email, items]) => (
      emailService.sendNewOrderNotificationEmail(email, {
        orderId: order._id,
        items,
        dashboardPath: '/artist-dashboard',
      })
    )),
    ...[...adminEmails].map((email) => emailService.sendNewOrderNotificationEmail(email, {
      orderId: order._id,
      items: order.items,
      dashboardPath: '/admin',
    })),
  ]);
}

async function sendOrderCreatedNotifications(order) {
  const artistUserIds = await Artist.find({ _id: { $in: order.items.map((item) => item.artistId).filter(Boolean) } })
    .select('userId');

  await Promise.all([
    notifyUsers([order.customer], {
      type: 'order_created',
      title: 'Order created',
      message: `Your order #${order._id.toString().slice(-6).toUpperCase()} was created and is awaiting payment confirmation.`,
      link: '/profile',
      metadata: { orderId: order._id, status: order.status },
    }),
    notifyRole('admin', {
      type: 'order_created',
      title: 'New order created',
      message: `Order #${order._id.toString().slice(-6).toUpperCase()} was created and is awaiting payment.`,
      link: '/admin',
      metadata: { orderId: order._id, status: order.status },
    }),
    notifyUsers(artistUserIds.map((artist) => artist.userId).filter(Boolean), {
      type: 'order_created',
      title: 'New order received',
      message: `A new order including your artwork was created and is awaiting payment confirmation.`,
      link: '/artist-dashboard',
      metadata: { orderId: order._id, status: order.status },
    }),
  ]);

  // Send Order Created pending-payment Email to the customer
  try {
    const customer = await User.findById(order.customer).select('name email');
    if (customer && customer.email) {
      await emailService.sendOrderCreatedEmail(customer.email, {
        customerName: customer.name,
        orderId: order._id,
        items: order.items,
        totalAmount: order.totalAmount,
      });
    }
  } catch (error) {
    console.error('Failed to send order creation pending-payment email:', error.message);
  }
}

async function sendOrderPaidNotifications(order) {
  const artistUserIds = await Artist.find({ _id: { $in: order.items.map((item) => item.artistId).filter(Boolean) } })
    .select('userId');

  await Promise.all([
    notifyUsers([order.customer], {
      type: 'payment_succeeded',
      title: 'Payment confirmed',
      message: `Payment for order #${order._id.toString().slice(-6).toUpperCase()} was successful and processing has started.`,
      link: '/profile',
      metadata: { orderId: order._id, status: order.status },
    }),
    notifyRole('admin', {
      type: 'payment_succeeded',
      title: 'Order paid',
      message: `Order #${order._id.toString().slice(-6).toUpperCase()} has been paid and is ready for processing.`,
      link: '/admin',
      metadata: { orderId: order._id, status: order.status },
    }),
    notifyUsers(artistUserIds.map((artist) => artist.userId).filter(Boolean), {
      type: 'payment_succeeded',
      title: 'Order ready to fulfill',
      message: `Payment cleared for an order containing your artwork. You can start fulfillment now.`,
      link: '/artist-dashboard',
      metadata: { orderId: order._id, status: order.status },
    }),
  ]);

  // Send Order Confirmation Email to the customer
  try {
    const customer = await User.findById(order.customer).select('name email');
    if (customer && customer.email) {
      await emailService.sendOrderConfirmationEmail(customer.email, {
        customerName: customer.name,
        orderId: order._id,
        items: order.items,
        totalAmount: order.totalAmount,
      });
    }
  } catch (error) {
    console.error('Failed to send order confirmation email:', error.message);
  }
}

async function sendOrderPaidSMSNotifications(order) {
  try {
    const customer = await User.findById(order.customer).select('phone');
    if (customer && customer.phone) {
      const buyerMessage = `Hi! Your payment for Artopus order #${order._id.toString().slice(-6).toUpperCase()} was successful! Tracking details will be shared once shipped.`;
      await sendSMS(customer.phone, buyerMessage);
    }

    for (const item of order.items) {
      if (item.artistId) {
        const artist = await Artist.findById(item.artistId);
        let phone = null;
        if (artist && artist.userId) {
          const artistUser = await User.findById(artist.userId).select('phone');
          if (artistUser) phone = artistUser.phone;
        }
        if (phone) {
          const artistMessage = `Artopus Artist Alert: Your artwork "${item.title}" has been purchased! Please visit your dashboard to fulfill order #${order._id.toString().slice(-6).toUpperCase()}.`;
          await sendSMS(phone, artistMessage);
        }
      }
    }
  } catch (error) {
    console.error('Failed to send order SMS notifications:', error.message);
  }
}

async function addFundsToArtistWallet(artistId, totalPrice, commissionRate, session = null) {
  const commissionPercent = typeof commissionRate === 'number' ? commissionRate : 18;
  const netAmount = Number((totalPrice * (1 - commissionPercent / 100)).toFixed(2));

  let wallet = await Wallet.findOne({ artist: artistId }).session(session);

  if (!wallet) {
    try {
      wallet = await Wallet.findOneAndUpdate(
        { artist: artistId },
        {
          $setOnInsert: {
            artist: artistId,
            balance: 0,
            lifetimeCredits: 0,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true, session }
      );
    } catch (error) {
      if (error?.code === 11000) {
        wallet = await Wallet.findOne({ artist: artistId }).session(session);
      } else {
        throw error;
      }
    }
  }

  if (!wallet) {
    throw new Error(`Unable to create or load wallet for artist ${artistId}`);
  }

  wallet.balance = Number((wallet.balance + netAmount).toFixed(2));
  wallet.lifetimeCredits = Number(((wallet.lifetimeCredits || 0) + netAmount).toFixed(2));
  await wallet.save({ session });

  return wallet;
}

async function creditArtistWallets(order, session = null) {
  for (const item of order.items) {
    if (!item.artistId) continue;

    const artist = await Artist.findById(item.artistId).session(session);
    if (!artist) continue;

    const grossAmount = item.price * item.quantity;
    const commissionPercent = typeof artist.commissionRate === 'number' ? artist.commissionRate : 18;
    const commissionAmount = Number(((grossAmount * commissionPercent) / 100).toFixed(2));
    const netAmount = Number((grossAmount - commissionAmount).toFixed(2));

    const existingCredit = await WalletTransaction.findOne({
      artist: artist._id,
      order: order._id,
      type: 'sale_credit',
      'metadata.productId': item.productId.toString(),
      'metadata.buyerOption': item.buyerOption,
    }).session(session);

    if (existingCredit) continue;

    artist.walletBalance = Number((artist.walletBalance + netAmount).toFixed(2));
    artist.lifetimeEarnings = Number((artist.lifetimeEarnings + netAmount).toFixed(2));
    await artist.save({ session });

    await addFundsToArtistWallet(artist._id, grossAmount, commissionPercent, session);

    await WalletTransaction.create([{
      artist: artist._id,
      order: order._id,
      amount: netAmount,
      commissionAmount,
      type: 'sale_credit',
      status: 'completed',
      note: `Sale credit for ${item.title}`,
      metadata: {
        productId: item.productId,
        buyerOption: item.buyerOption,
        grossAmount,
      },
    }], session ? { session } : undefined);
  }
}

async function recordCouponUsageIfNecessary(order) {
  if (!order || !order.couponId || !order.discountAmount) {
    return;
  }

  const existingUsage = await CouponUsage.findOne({
    couponId: order.couponId,
    userId: order.customer,
    orderId: order._id,
  });

  if (existingUsage) {
    return;
  }

  try {
    await recordCouponUsage(order.couponId, order.customer, order.discountAmount, order._id);
  } catch (error) {
    console.error('Failed to record coupon usage for order', order._id, error);
  }
}

async function decrementItemInventory(product, item, orderId, session = null) {
  const options = { new: true, ...(session ? { session } : {}) };

  if (product.type === 'original-artwork' && isOriginalOption(item.buyerOption)) {
    const update = {
      $set: { stockQuantity: 0 },
      $unset: { reservedBy: 1, reservationExpiresAt: 1 },
    };
    if (product.variants?.some((variant) => variant.category === 'Original')) {
      update.$set['variants.$[variant].stockQuantity'] = 0;
      options.arrayFilters = [{ 'variant.category': 'Original' }];
    }
    return Product.findOneAndUpdate(
      { _id: item.productId, inventoryStatus: 'reserved', reservedBy: orderId, reservationExpiresAt: { $gt: new Date() } },
      update,
      options
    );
  }

  const selectedVariant = getVariantForOption(product, item.buyerOption);
  if (selectedVariant) {
    const size = getPrintSize(item.buyerOption);
    const variantMatch = {
      category: selectedVariant.category,
      ...(size ? { size: { $regex: `^${size}$`, $options: 'i' } } : {}),
      stockQuantity: { $gte: item.quantity },
    };
    return Product.findOneAndUpdate(
      { _id: item.productId, variants: { $elemMatch: variantMatch } },
      { $inc: { 'variants.$[variant].stockQuantity': -item.quantity } },
      { ...options, arrayFilters: [{ 'variant._id': selectedVariant._id, 'variant.stockQuantity': { $gte: item.quantity } }] }
    );
  }

  return Product.findOneAndUpdate(
    { _id: item.productId, stockQuantity: { $gte: item.quantity } },
    { $inc: { stockQuantity: -item.quantity } },
    options
  );
}

async function refreshInventoryStatus(product, session = null) {
  product.inventoryStatus = hasAnyStock(product) ? 'available' : 'sold';
  // Keep sold listings active so the shop can show them in greyscale.
  product.isActive = true;
  await product.save(session ? { session } : undefined);
}

async function restoreItemInventory(productId, quantity, buyerOption) {
  const product = await Product.findById(productId);
  if (!product) return;
  if (product.type === 'original-artwork' && isOriginalOption(buyerOption)) {
    product.stockQuantity = 1;
  } else {
    const variant = getVariantForOption(product, buyerOption);
    if (variant) variant.stockQuantity += quantity;
    else product.stockQuantity += quantity;
  }
  await refreshInventoryStatus(product);
}

async function fulfillOrderWithoutTransaction(order) {
  if (!order || PAID_STATUSES.includes(order.status)) return order;

  const completedItems = [];
  for (const item of order.items) {
    const product = await Product.findById(item.productId);
    if (!product) {
      // Rollback previous updates
      for (const comp of completedItems) await restoreItemInventory(comp.productId, comp.quantity, comp.buyerOption);
      await releaseOriginalReservations(order._id);
      order.status = 'failed';
      order.statusHistory.push({ status: 'failed', note: 'Product not found' });
      await order.save();
      return order;
    }

    {
      const updatedProduct = await decrementItemInventory(product, item, order._id);

      if (!updatedProduct) {
        // Rollback previous updates
        for (const comp of completedItems) await restoreItemInventory(comp.productId, comp.quantity, comp.buyerOption);
        await releaseOriginalReservations(order._id);
        order.status = 'failed';
        order.statusHistory.push({ status: 'failed', note: 'Insufficient stock' });
        await order.save();
        return order;
      }

      await refreshInventoryStatus(updatedProduct);
      completedItems.push({ productId: item.productId, quantity: item.quantity, buyerOption: item.buyerOption });
    }
  }

  order.status = 'succeeded';
  order.statusHistory.push({ status: 'succeeded', note: 'Payment confirmed' });
  await order.save();

  await recordCouponUsageIfNecessary(order);
  await sendArtistNotifications(order);
  await creditArtistWallets(order);
  await sendOrderPaidNotifications(order);
  await sendOrderPaidSMSNotifications(order).catch(err => console.error('SMS notification error:', err));
  return order;
}

async function fulfillOrderWithTransaction(order) {
  if (!order || PAID_STATUSES.includes(order.status)) return order;

  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const orderInSession = await Order.findById(order._id).session(session);
    if (!orderInSession) {
      await session.abortTransaction();
      session.endSession();
      return null;
    }

    if (PAID_STATUSES.includes(orderInSession.status)) {
      await session.commitTransaction();
      session.endSession();
      return orderInSession;
    }

    for (const item of orderInSession.items) {
      const product = await Product.findById(item.productId).session(session);
      if (!product) {
        await session.abortTransaction();
        session.endSession();
        await releaseOriginalReservations(order._id);
        const finalOrder = await Order.findById(order._id);
        if (finalOrder) {
          finalOrder.status = 'failed';
          finalOrder.statusHistory.push({ status: 'failed', note: 'Product not found' });
          await finalOrder.save();
          return finalOrder;
        }
        return order;
      }

      {
        const updatedProduct = await decrementItemInventory(product, item, orderInSession._id, session);

        if (!updatedProduct) {
          await session.abortTransaction();
          session.endSession();
          await releaseOriginalReservations(order._id);

          const finalOrder = await Order.findById(order._id);
          if (finalOrder) {
            finalOrder.status = 'failed';
            finalOrder.statusHistory.push({ status: 'failed', note: 'Insufficient stock' });
            await finalOrder.save();
            return finalOrder;
          }
          return order;
        }

        await refreshInventoryStatus(updatedProduct, session);
      }
    }

    orderInSession.status = 'succeeded';
    orderInSession.statusHistory.push({ status: 'succeeded', note: 'Payment confirmed' });
    await orderInSession.save({ session });
    await creditArtistWallets(orderInSession, session);
    await session.commitTransaction();
    session.endSession();

    await recordCouponUsageIfNecessary(orderInSession);
    await sendArtistNotifications(orderInSession);
    await sendOrderPaidNotifications(orderInSession);
    await sendOrderPaidSMSNotifications(orderInSession).catch(err => console.error('SMS notification error:', err));
    return orderInSession;
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    await session.endSession();
    throw error;
  }
}

async function fulfillOrder(order) {
  if (!order) return order;
  const claimedOrder = await Order.findOneAndUpdate(
    { _id: order._id, status: { $in: ['created', 'failed'] }, paymentProcessing: { $ne: true } },
    { $set: { paymentProcessing: true } },
    { new: true }
  );
  if (!claimedOrder) return Order.findById(order._id);

  try {
    try {
      return await fulfillOrderWithTransaction(claimedOrder);
    } catch (error) {
      // Standalone MongoDB cannot start transactions. Never replay an uncertain/failed commit.
      if (error.code !== 20 || !/Transaction numbers are only allowed/.test(error.message)) throw error;
      return await fulfillOrderWithoutTransaction(claimedOrder);
    }
  } finally {
    await Order.updateOne({ _id: order._id }, { $set: { paymentProcessing: false } });
  }
}

async function buildCheckoutContext(rawItems) {
  const grouped = new Map();
  for (const item of rawItems) {
    const option = isOriginalOption(item.buyerOption) ? 'painting' : item.buyerOption;
    const key = `${item.productId}:${option}`;
    const previous = grouped.get(key);
    grouped.set(key, { ...item, buyerOption: option, quantity: item.quantity + (previous?.quantity || 0) });
  }
  const items = [...grouped.values()];
  const ids = items.map((item) => item.productId);
  const products = await Product.find({ _id: { $in: ids }, isActive: true });
  const productMap = new Map(products.map((product) => [product._id.toString(), product]));
  let total = 0;
  const orderItems = [];
  const requiredStock = new Map();

  for (const item of items) {
    const product = productMap.get(item.productId);
    if (!product) {
      return { error: `Product ${item.productId} not available` };
    }

    if (product.inventoryStatus === 'sold') {
      return { error: `${product.title} is sold out` };
    }

    const isBuyingOriginal = item.buyerOption === 'original' || item.buyerOption === 'painting' || !item.buyerOption;
    if (product.type === 'original-artwork' && isBuyingOriginal && getAvailableStock(product, item.buyerOption) < item.quantity) {
      return { error: `The original painting for ${product.title} is sold out` };
    }

    if (!isBuyingOriginal && getAvailableStock(product, item.buyerOption) < item.quantity) {
      return { error: `Insufficient stock for ${product.title} (${item.buyerOption})` };
    }

    if (product.type === 'merchandise' && !getVariantForOption(product, item.buyerOption) && product.stockQuantity < item.quantity) {
      return { error: `Insufficient stock for ${product.title}` };
    }

    if (product.variants?.length && (item.buyerOption === 'print' || item.buyerOption?.startsWith('print-'))
      && !getVariantForOption(product, item.buyerOption)) return { error: 'The selected print format is unavailable.' };
    const variant = getVariantForOption(product, item.buyerOption);
    const stockKey = `${product._id}:${variant?._id || 'listing'}`;
    const quantityRequired = (requiredStock.get(stockKey) || 0) + item.quantity;
    requiredStock.set(stockKey, quantityRequired);
    if (quantityRequired > getAvailableStock(product, item.buyerOption)) return { error: 'Combined quantity exceeds available stock for this purchased option.' };
    const purchasePolicy = purchasedOptionPolicy(product, item.buyerOption);
    if (purchasePolicy.isCustom && !purchasePolicy.customTimeline.trim()) return { error: 'Contact Artopus to confirm the custom production and delivery timeline before purchase.' };
    const buyerOption = resolveBuyerOption(product, item.buyerOption);
    total += buyerOption.unitPrice * item.quantity;
    orderItems.push({
      productId: product._id,
      title: product.title,
      price: buyerOption.unitPrice,
      quantity: item.quantity,
      artistEmail: product.artistEmail,
      artistId: product.artistId,
      buyerOption: item.buyerOption || 'painting',
      buyerOptionLabel: buyerOption.label,
      purchasePolicy,
    });
  }

  return { total, orderItems };
}

async function buildQuote(body, userId) {
  const { items, shippingAddress, couponCode } = body;
  validateShippingAddress(shippingAddress);
  const policy = await getCommercePolicy();
  const checkoutContext = await buildCheckoutContext(items);
  if (checkoutContext.error) throw policyError(checkoutContext.error);
  const { total, orderItems } = checkoutContext;
  let discountAmount = 0;
  let couponId = null;
  let appliedCouponCode = null;
  if (couponCode) {
    const result = await validateCoupon(couponCode, total, userId, orderItems);
    if (!result.valid) throw policyError(result.message);
    discountAmount = money(result.discount);
    couponId = result.coupon.id;
    appliedCouponCode = couponCode.toUpperCase().trim();
  }
  const subtotalAfterDiscount = money(total - discountAmount);
  const taxAmount = await calculateTax(subtotalAfterDiscount, shippingAddress.state);
  const taxRate = subtotalAfterDiscount > 0 ? taxAmount / subtotalAfterDiscount : 0;
  // Shipping is a gross, GST-inclusive charge. Never add an assumed shipping tax.
  const shippingAmount = SHIPPING_PAISE / 100;
  const shippingTaxAmount = policy.accountantConfirmed && policy.shippingGstRate !== null
    ? money(shippingAmount - shippingAmount / (1 + policy.shippingGstRate / 100)) : null;
  const totalAmount = money(subtotalAfterDiscount + taxAmount + shippingAmount);
  let cumulative = 0;
  let allocatedDiscount = 0;
  let allocatedTax = 0;
  orderItems.forEach((item) => {
    item.lineSubtotal = money(item.price * item.quantity);
    cumulative = money(cumulative + item.lineSubtotal);
    const discount = total ? Math.round(discountAmount * 100 * cumulative / total) : 0;
    const tax = total ? Math.round(taxAmount * 100 * cumulative / total) : 0;
    item.lineDiscount = (discount - allocatedDiscount) / 100;
    item.lineTax = (tax - allocatedTax) / 100;
    item.lineTotal = money(item.lineSubtotal - item.lineDiscount + item.lineTax);
    allocatedDiscount = discount;
    allocatedTax = tax;
  });
  const serviceablePincodes = policy.serviceablePincodes;
  const policySnapshot = { ...policy };
  for (const key of ['_id', '__v', 'createdAt', 'updatedAt', 'approvedBy', 'serviceablePincodes']) delete policySnapshot[key];
  const serviceable = serviceablePincodes.includes(String(shippingAddress.zip).trim());
  const canPay = policy.operationalApproved && serviceable;
  const totalBreakdown = { subtotal: money(total), discountAmount, taxAmount, shippingAmount, shippingTaxAmount, totalAmount, currency: 'INR' };
  const quote = { items: orderItems, subtotal: money(total), discountAmount, couponId, couponCode: appliedCouponCode,
    taxRate, taxAmount, shippingAmount, shippingTaxTreatment: 'inclusive', shippingTaxAmount,
    totalAmount, totalBreakdown, policyVersion: policy.version, policySnapshot,
    quotedShippingAddress: shippingAddress, canPay, serviceable,
    paymentUnavailableReason: !policy.operationalApproved ? 'Online checkout is temporarily unavailable. Contact Artopus for assistance.'
      : !serviceable ? 'This PIN code is not currently confirmed serviceable. Contact Artopus for assistance.' : '' };
  quote.fingerprint = createHash('sha256').update(JSON.stringify(quote)).digest('hex');
  return quote;
}

router.post('/quote', authMiddleware, validate(createIntentSchema), async (req, res, next) => {
  try { return res.json(await buildQuote(req.body, req.user._id)); } catch (error) { return next(error); }
});

router.post('/create-intent', authMiddleware, validate(createIntentSchema), async (req, res, next) => {
  try {
    const { shippingAddress, quoteFingerprint } = req.body;
    const quote = await buildQuote(req.body, req.user._id);
    if (!quote.canPay) return res.status(409).json({ message: quote.paymentUnavailableReason });
    if (quoteFingerprint && quoteFingerprint !== quote.fingerprint) return res.status(409).json({ message: 'Your quote changed. Review the refreshed total before paying.' });
    const { items: orderItems, subtotal: total, discountAmount, couponId, couponCode: appliedCouponCode, taxRate, taxAmount, totalAmount: totalWithTaxAndDiscount } = quote;
    const policyFields = { shippingAmount: quote.shippingAmount, shippingTaxTreatment: quote.shippingTaxTreatment,
      shippingTaxAmount: quote.shippingTaxAmount, policyVersion: quote.policyVersion, policySnapshot: quote.policySnapshot,
      totalBreakdown: quote.totalBreakdown, quotedShippingAddress: quote.quotedShippingAddress };

    if (isPhonePeConfigured()) {
      const merchantOrderId = `phonepe_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const order = await Order.create({
        customer: req.user._id,
        items: orderItems,
        subtotal: total,
        couponCode: appliedCouponCode,
        couponId,
        discountAmount,
        taxRate,
        taxAmount,
        totalAmount: totalWithTaxAndDiscount,
        paymentIntentId: merchantOrderId,
        paymentProvider: 'phonepe',
        shippingAddress,
        status: 'created',
        ...policyFields,
      });
      if (!(await reserveOriginals(order))) {
        await Order.findByIdAndDelete(order._id);
        return res.status(409).json({ message: 'The original artwork is currently reserved' });
      }
      sendOrderCreatedNotifications(order).catch((error) => console.error('Background order creation notification failed:', error));

      try {
        const redirectBase = process.env.PHONEPE_REDIRECT_BASE_URL || process.env.CLIENT_URL || 'http://localhost:5173';
        const redirectUrl = `${redirectBase}/order-success/${order._id}?gateway=phonepe`;
        const phonePePayload = {
          merchantOrderId,
          amount: Math.round(totalWithTaxAndDiscount * 100),
          redirectUrl,
          expireAfter: Math.round(getReservationDurationMs() / 1000),
          metaInfo: {
            udf1: req.user._id.toString(),
            udf2: order._id.toString(),
          },
          paymentFlow: {
            type: 'PG_CHECKOUT',
            message: `Artopus order ${order._id}`,
            merchantUrls: {
              redirectUrl,
            },
          },
        };

        const providerResponse = await createPhonePePaymentUrl(phonePePayload);
        const paymentUrl = extractPhonePeRedirectUrl(providerResponse);

        if (!paymentUrl) {
          await releaseOriginalReservations(order._id);
          await Order.findByIdAndDelete(order._id);
          return res.status(502).json({ message: 'PhonePe did not return a checkout URL' });
        }

        return res.json({
          provider: 'phonepe',
          redirectUrl: paymentUrl,
          orderId: order._id,
          totalAmount: order.totalAmount,
        });
      } catch (error) {
        await releaseOriginalReservations(order._id);
        await Order.findByIdAndDelete(order._id);
        console.error('PhonePe payment initiation failed:', error.message);
        return res.status(502).json({ message: 'Payment gateway unavailable. Please try again later.' });
      }
    }

    let paymentIntentId = `mock_pi_${Date.now()}`;
    let clientSecret = `mock_secret_${Date.now()}`;
    let paymentProvider = 'mock';

    if (stripe) {
      try {
        const paymentIntent = await stripe.paymentIntents.create({
          amount: Math.round(totalWithTaxAndDiscount * 100),
          currency: 'inr',
          metadata: { integration_check: 'accept_a_payment' },
        });
        paymentIntentId = paymentIntent.id;
        clientSecret = paymentIntent.client_secret;
        paymentProvider = 'stripe';
      } catch (error) {
        console.error('Stripe payment initiation failed:', error.message);
        return res.status(502).json({ message: 'Payment gateway unavailable. Please try again later.' });
      }
    }

    if (paymentProvider === 'mock' && !isMockPaymentEnabled()) {
      return res.status(503).json({ message: 'Payment gateway unavailable. Please try again later.' });
    }

    const order = await Order.create({
      customer: req.user._id,
      items: orderItems,
      subtotal: total,
      couponCode: appliedCouponCode,
      couponId,
      discountAmount,
      taxRate,
      taxAmount,
      totalAmount: totalWithTaxAndDiscount,
      paymentIntentId,
      paymentProvider,
      shippingAddress,
      status: 'created',
      ...policyFields,
    });
    if (!(await reserveOriginals(order))) {
      await Order.findByIdAndDelete(order._id);
      return res.status(409).json({ message: 'The original artwork is currently reserved' });
    }
    sendOrderCreatedNotifications(order).catch((error) => console.error('Background order creation notification failed:', error));

    if (paymentProvider === 'mock') {
      await fulfillOrder(order);
    }

    return res.json({ clientSecret, orderId: order._id, provider: paymentProvider, totalAmount: order.totalAmount });
  } catch (error) {
    return next(error);
  }
});

router.get('/phonepe/status/:orderId', authMiddleware, async (req, res, next) => {
  try {
    const query = req.user.role === 'admin'
      ? { _id: req.params.orderId }
      : { _id: req.params.orderId, customer: req.user._id };

    const order = await Order.findOne(query);
    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    if (order.paymentProvider !== 'phonepe') {
      return res.json({ order, providerState: order.status });
    }

    if (PAID_STATUSES.includes(order.status)) {
      return res.json({ order, providerState: 'COMPLETED', providerStatus: 'succeeded' });
    }

    try {
      const providerPayload = await fetchPhonePeOrderStatus(order.paymentIntentId);
      const providerState = extractPhonePeState(providerPayload);
      const mappedStatus = mapPhonePeStateToOrderStatus(providerPayload);

      if (!matchesPaymentAmount(order, providerPayload.amount)
        || (providerPayload.merchantOrderId && providerPayload.merchantOrderId !== order.paymentIntentId)) {
        return res.status(502).json({ message: 'PhonePe payment details do not match the order' });
      }

      let updatedOrder = order;
      if (mappedStatus === 'succeeded') {
        updatedOrder = await fulfillOrder(order);
      } else if (mappedStatus === 'failed') {
        updatedOrder = await markPaymentFailed(order._id);
      }

      return res.json({
        order: updatedOrder,
        providerState,
        providerStatus: PAID_STATUSES.includes(updatedOrder?.status) ? 'succeeded' : mappedStatus,
      });
    } catch (err) {
      console.error('PhonePe status fetch error, falling back to local order state:', err.message);
      return res.json({
        order,
        providerState: order.status,
        providerStatus: 'unknown',
        error: err.message,
      });
    }
  } catch (error) {
    return next(error);
  }
});

// PhonePe webhook callback
router.post('/phonepe/webhook', async (req, res) => {
  let callback;
  try {
    callback = validatePhonePeCallback(req.body, req.headers);
  } catch (error) {
    return res.status(error.statusCode === 503 ? 503 : 400)
      .json({ success: false, message: 'PhonePe callback could not be authenticated' });
  }

  try {
    if (!callback || typeof callback !== 'object' || Array.isArray(callback)
      || !callback.payload || typeof callback.payload !== 'object' || Array.isArray(callback.payload)) {
      return res.status(400).json({ success: false, message: 'Invalid PhonePe callback payload' });
    }
    const event = callback.event || callback.type;
    if (typeof event !== 'string' || !event) {
      return res.status(400).json({ success: false, message: 'Missing PhonePe callback event' });
    }
    const completed = ['checkout.order.completed', 'pg.order.completed', 'CHECKOUT_ORDER_COMPLETED', 'PG_ORDER_COMPLETED'].includes(event);
    const failed = ['checkout.order.failed', 'pg.order.failed', 'CHECKOUT_ORDER_FAILED', 'PG_ORDER_FAILED'].includes(event);
    // Refund and individual-attempt failures must not change the checkout order.
    if (!completed && !failed) return res.json({ success: true, ignored: true });

    const payload = callback.payload;
    if (!payload || typeof payload.merchantOrderId !== 'string' || !payload.merchantOrderId) {
      return res.status(400).json({ success: false, message: 'Missing merchant order ID' });
    }
    const mappedStatus = mapPhonePeStateToOrderStatus(payload);
    if ((completed && mappedStatus !== 'succeeded') || (failed && mappedStatus !== 'failed')) {
      return res.status(400).json({ success: false, message: 'Conflicting PhonePe callback state' });
    }

    const order = await Order.findOne({ paymentIntentId: payload.merchantOrderId, paymentProvider: 'phonepe' });
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    if (!matchesPaymentAmount(order, payload.amount)) {
      return res.status(400).json({ success: false, message: 'Payment amount does not match the order' });
    }

    if (mappedStatus === 'succeeded') {
      await fulfillOrder(order);
    } else if (mappedStatus === 'failed') {
      await markPaymentFailed(order._id);
    }

    return res.json({ success: true });
  } catch (error) {
    console.error('PhonePe Webhook processing error:', error);
    return res.status(500).json({ success: false });
  }
});

// Stripe webhook endpoint
router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const signature = req.headers['stripe-signature'];
  let event;

  if (!stripe) return res.status(503).json({ message: 'Payment gateway unavailable' });

  try {
    event = stripe.webhooks.constructEvent(req.body, signature, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (error) {
    console.error('Webhook signature error', error.message);
    return res.status(400).send(`Webhook Error: ${error.message}`);
  }

  if (event.type === 'payment_intent.succeeded') {
    try {
      const paymentIntent = event.data.object;
      const order = await Order.findOne({ paymentIntentId: paymentIntent.id, paymentProvider: 'stripe' });
      if (!order) {
        return res.status(404).json({ received: true });
      }

      if (paymentIntent.currency !== 'inr' || !matchesPaymentAmount(order, paymentIntent.amount_received)) {
        return res.status(400).json({ received: false, message: 'Payment amount or currency does not match the order' });
      }

      const updatedOrder = await fulfillOrder(order);
      if (updatedOrder && updatedOrder.status === 'failed') {
        return res.json({ received: true, note: 'insufficient_stock' });
      }

      return res.json({ received: true });
    } catch (error) {
      console.error('Webhook processing error', error);
      return res.status(500).json({ received: false });
    }
  }

  if (['payment_intent.payment_failed', 'payment_intent.canceled'].includes(event.type)) {
    const paymentIntent = event.data.object;
    const order = await Order.findOne({ paymentIntentId: paymentIntent.id, paymentProvider: 'stripe' });
    if (order) await markPaymentFailed(order._id);
  }

  return res.json({ received: true });
});

export default router;
