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
  stripe = obj;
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

function buildExpectedDeliveryDate() {
  const expectedDeliveryDate = new Date();
  expectedDeliveryDate.setDate(expectedDeliveryDate.getDate() + 7);
  return expectedDeliveryDate;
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
  if (!order || order.status === 'succeeded') return order;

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
  if (!order || order.status === 'succeeded') return order;

  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const orderInSession = await Order.findById(order._id).session(session);
    if (!orderInSession) {
      await session.abortTransaction();
      session.endSession();
      return null;
    }

    if (orderInSession.status === 'succeeded') {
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
    await session.abortTransaction();
    session.endSession();
    throw error;
  }
}

async function fulfillOrder(order) {
  if (process.env.NODE_ENV === 'test') {
    return fulfillOrderWithoutTransaction(order);
  }

  try {
    return await fulfillOrderWithTransaction(order);
  } catch (error) {
    console.warn('Transaction failed, falling back to non-transactional order fulfillment:', error.message);
    return await fulfillOrderWithoutTransaction(order);
  }
}

async function buildCheckoutContext(items) {
  const ids = items.map((item) => item.productId);
  const products = await Product.find({ _id: { $in: ids }, isActive: true });
  const productMap = new Map(products.map((product) => [product._id.toString(), product]));
  let total = 0;
  const orderItems = [];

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
    });
  }

  return { total, orderItems };
}

router.post('/create-intent', authMiddleware, validate(createIntentSchema), async (req, res, next) => {
  try {
    const { items, shippingAddress, couponCode } = req.body;
    const checkoutContext = await buildCheckoutContext(items);
    if (checkoutContext.error) {
      return res.status(400).json({ message: checkoutContext.error });
    }

    const { total, orderItems } = checkoutContext;
    const expectedDeliveryDate = buildExpectedDeliveryDate();

    // Apply coupon if provided
    let discountAmount = 0;
    let couponId = null;
    let appliedCouponCode = null;

    if (couponCode) {
      const couponValidation = await validateCoupon(couponCode, total, req.user._id, orderItems);
      if (!couponValidation.valid) {
        return res.status(400).json({ message: couponValidation.message });
      }

      discountAmount = couponValidation.discount;
      couponId = couponValidation.coupon.id;
      appliedCouponCode = couponCode.toUpperCase().trim();
    }

    // Calculate total after discount
    const subtotal = Math.round((total - discountAmount) * 100) / 100;

    // Calculate tax based on shipping state (after discount)
    const taxAmount = await calculateTax(subtotal, shippingAddress && shippingAddress.state);
    const taxRate = subtotal > 0 ? taxAmount / subtotal : 0;
    const totalWithTaxAndDiscount = Math.round((subtotal + taxAmount) * 100) / 100;

    if (isPhonePeConfigured() && process.env.NODE_ENV !== 'test') {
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
        expectedDeliveryDate,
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
          await Order.findByIdAndDelete(order._id);
          return res.status(502).json({ message: 'PhonePe did not return a checkout URL' });
        }

        return res.json({
          provider: 'phonepe',
          redirectUrl: paymentUrl,
          orderId: order._id,
        });
      } catch (error) {
        await releaseOriginalReservations(order._id);
        await Order.findByIdAndDelete(order._id);
        throw error;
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
        console.error('Stripe error, falling back to mock mode:', error.message);
      }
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
      expectedDeliveryDate,
    });
    if (!(await reserveOriginals(order))) {
      await Order.findByIdAndDelete(order._id);
      return res.status(409).json({ message: 'The original artwork is currently reserved' });
    }
    sendOrderCreatedNotifications(order).catch((error) => console.error('Background order creation notification failed:', error));

    if (paymentProvider === 'mock') {
      await fulfillOrder(order);
    }

    return res.json({ clientSecret, orderId: order._id, provider: paymentProvider });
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

    try {
      const providerPayload = await fetchPhonePeOrderStatus(order.paymentIntentId);
      const providerState = extractPhonePeState(providerPayload);
      const mappedStatus = mapPhonePeStateToOrderStatus(providerPayload);

      let updatedOrder = order;
      if (mappedStatus === 'succeeded') {
        updatedOrder = await fulfillOrder(order);
      } else if (mappedStatus === 'failed') {
        await releaseOriginalReservations(order._id);
        await Order.findByIdAndDelete(order._id);
        return res.json({
          order: null,
          providerState,
          providerStatus: 'failed',
        });
      }

      return res.json({
        order: updatedOrder,
        providerState,
        providerStatus: mappedStatus,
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
router.post('/phonepe/webhook', express.json(), async (req, res) => {
  try {
    const isValid = validatePhonePeCallback(req.body, req.headers);
    if (!isValid && process.env.NODE_ENV !== 'test') {
      console.error('PhonePe Webhook validation failed');
      return res.status(400).json({ success: false, message: 'Invalid signature' });
    }

    const base64Response = req.body?.response;
    if (!base64Response) {
      return res.status(400).json({ success: false, message: 'Missing response data' });
    }

    const decodedJson = Buffer.from(base64Response, 'base64').toString('utf-8');
    const payload = JSON.parse(decodedJson);

    const merchantOrderId = payload.data?.merchantTransactionId;
    if (!merchantOrderId) {
      return res.status(400).json({ success: false, message: 'Missing transaction ID' });
    }

    const order = await Order.findOne({ paymentIntentId: merchantOrderId });
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    const mappedStatus = mapPhonePeStateToOrderStatus(payload.data);

    if (mappedStatus === 'succeeded') {
      await fulfillOrder(order);
    } else if (mappedStatus === 'failed' && order.status === 'created') {
      await releaseOriginalReservations(order._id);
      order.status = 'failed';
      await order.save();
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

  try {
    event = stripe.webhooks.constructEvent(req.body, signature, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (error) {
    console.error('Webhook signature error', error.message);
    return res.status(400).send(`Webhook Error: ${error.message}`);
  }

  if (event.type === 'payment_intent.succeeded') {
    try {
      const paymentIntent = event.data.object;
      const order = await Order.findOne({ paymentIntentId: paymentIntent.id });
      if (!order) {
        return res.status(404).json({ received: true });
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
    const order = await Order.findOne({ paymentIntentId: paymentIntent.id, status: 'created' });
    if (order) {
      await releaseOriginalReservations(order._id);
      order.status = 'failed';
      await order.save();
    }
  }

  return res.json({ received: true });
});

export default router;
