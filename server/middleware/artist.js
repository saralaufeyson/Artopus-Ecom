import { isArtistRoleEnabled } from '../config/features.js';

export function artistMiddleware(req, res, next) {
  if (!isArtistRoleEnabled()) {
    return res.status(503).json({
      message: 'Artist access is temporarily unavailable.',
      code: 'ARTIST_ROLE_DISABLED',
    });
  }
  if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
  if (req.user.role !== 'artist') return res.status(403).json({ message: 'Artist access required' });
  return next();
}
