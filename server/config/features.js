export function isArtistRoleEnabled() {
  return process.env.ARTIST_ROLE_ENABLED === 'true';
}

export function requireArtistRoleEnabled(req, res, next) {
  if (!isArtistRoleEnabled()) {
    return res.status(503).json({
      message: 'Artist access is temporarily unavailable.',
      code: 'ARTIST_ROLE_DISABLED',
    });
  }

  return next();
}
