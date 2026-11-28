import express from 'express';
import Order from '../models/Order.js';
import Return from '../models/Return.js';
import { PAID_STATUSES, policyError } from '../utils/commercePolicy.js';
import { authMiddleware } from '../middleware/auth.js';
import { adminMiddleware } from '../middleware/admin.js';
import Artist from '../models/Artist.js';
import User from '../models/User.js';
import { buildTrackingWhatsAppMessage, sendWhatsAppMessage } from '../utils/whatsapp.js';
import { notifyRole, notifyUsers } from '../utils/notifications.js';
import { emailService } from '../utils/emailService.js';

const router = express.Router();

async function recordFulfillment(order, body, artistId = null) {
  if (!PAID_STATUSES.includes(order.status)) throw policyError('Payment must be verified by the gateway before fulfillment.');
  const selected = order.items.filter((item) => (!artistId || String(item.artistId) === String(artistId))
    && (!body.itemIds || body.itemIds.includes(String(item._id))) && item.cancelledQuantity < item.quantity);
  if (!selected.length) throw policyError('No uncancelled purchased items selected.');
  if (await Return.exists({ orderId: order._id, kind: 'cancellation', status: 'requested' })) throw policyError('Review pending cancellation requests before fulfillment.', 409);
  const timestamp = new Date(body.occurredAt);
  if (!Number.isFinite(timestamp.getTime()) || timestamp > new Date() || timestamp < order.createdAt) throw policyError('Supply the actual event timestamp (occurredAt).');
  const status = body.status;
  for (const item of selected) {
    if (status === 'production_started') {
      if (!item.purchasePolicy?.isCustom || item.dispatchedAt) throw policyError('Production start applies to undispatched custom items.');
      item.productionStartedAt ||= timestamp;
    } else if (status === 'shipped') {
      if (item.deliveredAt) throw policyError('Delivered items cannot regress to shipped.');
      item.dispatchedAt ||= timestamp;
    } else if (status === 'delivered') {
      if (!item.dispatchedAt || timestamp < item.dispatchedAt) throw policyError('Record dispatch before actual delivery.');
      if (item.deliveredAt && item.deliveredAt.getTime() !== timestamp.getTime()) throw policyError('Actual delivery is already recorded.');
      item.deliveredAt ||= timestamp;
    } else throw policyError('Fulfillment cannot mark or regress payment status.');
  }
  const active = order.items.filter((item) => item.cancelledQuantity < item.quantity);
  const nextStatus = active.every((item) => item.deliveredAt) ? 'delivered' : active.some((item) => item.dispatchedAt) ? 'shipped' : 'succeeded';
  const fields = { items: order.items.toObject(), status: nextStatus };
  if (nextStatus === 'delivered') fields.deliveredAt = new Date(Math.max(...active.map((item) => item.deliveredAt.getTime())));
  if (active.some((item) => item.dispatchedAt)) fields.dispatchedAt = new Date(Math.min(...active.filter((item) => item.dispatchedAt).map((item) => item.dispatchedAt.getTime())));
  for (const key of ['deliveryPartner', 'trackingNumber', 'trackingUrl']) if (body[key] !== undefined) fields[key] = body[key];
  const updated = await Order.findOneAndUpdate({ _id: order._id, __v: order.__v, status: order.status },
    { $set: fields, $inc: { __v: 1 }, $push: { statusHistory: { status, note: body.note || 'Actual fulfillment event recorded' } } }, { new: true, runValidators: true });
  if (!updated) throw policyError('Order changed. Refresh before recording fulfillment.', 409);
  return updated;
}

// GET /api/orders?artistId=
router.get('/', authMiddleware, async (req, res, next) => {
  try {
    const { artistId } = req.query;

    if (artistId) {
      if (req.user.role !== 'admin') {
        const artist = await Artist.findOne({ _id: artistId, userId: req.user._id, isActive: true });
        if (!artist) return res.status(403).json({ message: 'Not allowed to view these orders' });
      }

      const orders = await Order.find({ 'items.artistId': artistId })
        .populate('customer', 'name email')
        .sort({ createdAt: -1 });

      return res.json(orders);
    }

    const orders = await Order.find({ customer: req.user._id }).sort({ createdAt: -1 });
    res.json(orders);
  } catch (err) {
    next(err);
  }
});

// GET /api/orders/my-orders
router.get('/my-orders', authMiddleware, async (req, res, next) => {
  try {
    const orders = await Order.find({ customer: req.user._id }).sort({ createdAt: -1 });
    res.json(orders);
  } catch (err) {
    next(err);
  }
});

// GET /api/orders/:id
router.get('/:id', authMiddleware, async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id).populate('customer', 'name');
    if (!order) return res.status(404).json({ message: 'Order not found' });

    if (req.user.role !== 'admin' && String(order.customer?._id || order.customer) !== String(req.user._id)) {
      const artist = await Artist.findOne({ userId: req.user._id, isActive: true });
      const canView = artist && order.items.some((item) => String(item.artistId) === String(artist._id));
      if (!canView) return res.status(404).json({ message: 'Order not found' });
    }

    res.json(order);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/orders/:id/status
router.patch('/:id/status', authMiddleware, async (req, res, next) => {
  try {
    const { status, artistId } = req.body;
    const allowed = ['shipped', 'delivered', 'production_started'];
    if (!allowed.includes(status)) return res.status(400).json({ message: 'Invalid status' });

    if (!artistId) return res.status(400).json({ message: 'artistId is required' });

    if (req.user.role !== 'admin') {
      const artist = await Artist.findOne({ _id: artistId, userId: req.user._id, isActive: true });
      if (!artist) return res.status(403).json({ message: 'Artist access required' });
    }

    let order = await Order.findOne({ _id: req.params.id, 'items.artistId': artistId });
    if (!order) return res.status(404).json({ message: 'Order not found' });

    order = await recordFulfillment(order, req.body, artistId);

    const customer = await User.findById(order.customer).select('whatsappNumber');
    if (customer?.whatsappNumber) {
      sendWhatsAppMessage(customer.whatsappNumber, buildTrackingWhatsAppMessage(order, status))
        .catch((error) => console.error('Silent fail on WhatsApp notification:', error.message));
    }

    await Promise.all([
      notifyUsers([order.customer], {
        type: `order_${status}`,
        title: `Order ${status}`,
        message: `Your order #${order._id.toString().slice(-6).toUpperCase()} was marked ${status}.`,
        link: '/profile',
        metadata: { orderId: order._id, status, artistId },
      }),
      notifyRole('admin', {
        type: `order_${status}`,
        title: `Order ${status}`,
        message: `Artist fulfillment updated order #${order._id.toString().slice(-6).toUpperCase()} to ${status}.`,
        link: '/admin',
        metadata: { orderId: order._id, status, artistId },
      }),
    ]);

    res.json(order);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/orders (admin)
router.get('/admin/orders', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const orders = await Order.find().populate('customer', 'name email').sort({ createdAt: -1 });
    res.json(orders);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/orders/:id/status
router.patch('/admin/orders/:id/status', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const { status } = req.body;
    const allowed = ['shipped', 'delivered', 'production_started'];
    if (!allowed.includes(status)) return res.status(400).json({ message: 'Invalid status' });
    let order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    order = await recordFulfillment(order, req.body);

    const customer = await User.findById(order.customer).select('name email whatsappNumber');
    if (customer?.whatsappNumber && ['shipped', 'delivered'].includes(status)) {
      sendWhatsAppMessage(customer.whatsappNumber, buildTrackingWhatsAppMessage(order, status))
        .catch((error) => console.error('Silent fail on WhatsApp notification:', error.message));
    }

    if (customer?.email) {
      if (status === 'shipped') {
        emailService.sendOrderShippedEmail(customer.email, {
          customerName: customer.name,
          orderId: order._id,
          deliveryPartner: order.deliveryPartner,
          trackingNumber: order.trackingNumber,
          trackingUrl: order.trackingUrl
        }).catch((err) => console.error('Silent fail on order shipped email:', err.message));
      } else if (status === 'delivered') {
        emailService.sendOrderDeliveredEmail(customer.email, {
          customerName: customer.name,
          orderId: order._id
        }).catch((err) => console.error('Silent fail on order delivered email:', err.message));
      }
    }

    const relatedArtists = await Artist.find({ _id: { $in: order.items.map((item) => item.artistId).filter(Boolean) } }).select('userId');
    await Promise.all([
      notifyUsers([order.customer], {
        type: `order_${status}`,
        title: `Order ${status === 'succeeded' ? 'processing' : status}`,
        message: status === 'succeeded'
          ? `Your order #${order._id.toString().slice(-6).toUpperCase()} is now being processed.`
          : `Your order #${order._id.toString().slice(-6).toUpperCase()} was marked ${status}.`,
        link: '/profile',
        metadata: { orderId: order._id, status },
      }),
      notifyRole('admin', {
        type: `order_${status}`,
        title: `Order ${status}`,
        message: `Order #${order._id.toString().slice(-6).toUpperCase()} was updated to ${status}.`,
        link: '/admin',
        metadata: { orderId: order._id, status },
      }),
      notifyUsers(relatedArtists.map((artist) => artist.userId).filter(Boolean), {
        type: `order_${status}`,
        title: `Order ${status}`,
        message: status === 'succeeded'
          ? 'An order containing your artwork is now marked paid and processing.'
          : `An order containing your artwork was marked ${status}.`,
        link: '/artist-dashboard',
        metadata: { orderId: order._id, status },
      }),
    ]);

    res.json(order);
  } catch (err) {
    next(err);
  }
});

export default router;
