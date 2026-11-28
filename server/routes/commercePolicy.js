import express from 'express';
import CommercePolicy from '../models/CommercePolicy.js';
import { getCommercePolicy } from '../utils/commercePolicy.js';
import { authMiddleware } from '../middleware/auth.js';
import { adminMiddleware } from '../middleware/admin.js';

const router = express.Router();
router.get('/', async (req, res, next) => {
  try {
    const policy = await getCommercePolicy();
    // The PIN allowlist and approval identity are administrative configuration.
    const { serviceablePincodes } = policy;
    const publicPolicy = { ...policy };
    delete publicPolicy.serviceablePincodes; delete publicPolicy.approvedBy;
    res.json({ ...publicPolicy, serviceabilityConfigured: serviceablePincodes.length > 0 });
  } catch (error) { next(error); }
});

router.post('/versions', authMiddleware, adminMiddleware, async (req, res, next) => {
  try {
    const allowed = Object.keys(CommercePolicy.schema.paths).filter((key) => !['_id', '__v', 'createdAt', 'updatedAt', 'approvedBy'].includes(key));
    if (Object.keys(req.body).some((key) => !allowed.includes(key))) return res.status(400).json({ message: 'Unknown policy setting' });
    const settings = new CommercePolicy({ ...req.body, approvedBy: req.user._id });
    if (!settings.version || settings.processingMinDays > settings.processingMaxDays || settings.deliveryMinDays > settings.deliveryMaxDays
      || settings.serviceablePincodes.some((pin) => !/^[1-9]\d{5}$/.test(pin))
      || (settings.accountantConfirmed && settings.shippingGstRate === null)) {
      return res.status(400).json({ message: 'Check version, estimates, PIN codes and accountant-confirmed GST rate.' });
    }
    await settings.save();
    return res.status(201).json(settings);
  } catch (error) {
    if (error.code === 11000 || error.name === 'ValidationError') return res.status(400).json({ message: 'Use a unique version and valid settings.' });
    return next(error);
  }
});
export default router;
