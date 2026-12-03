/**
 * JWT authentication middleware.
 * Validates the Bearer token on protected routes and attaches verified user identity
 * to `req.user` (never trusting a user ID from the request body/params).
 */
function createAuthMiddleware({ tokenService, authRepository }) {
  return async function requireAuth(req, res, next) {
    try {
      const authHeader = req.headers.authorization || '';
      const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      if (!match || !match[1]) {
        return res.status(401).json({ error: 'Authentication required. Please log in.' });
      }

      const token = match[1].trim();
      let payload;
      try {
        payload = tokenService.verifyAccessToken(token);
      } catch (err) {
        return res.status(401).json({
          error: err?.message === 'Token has been logged out'
            ? 'Session logged out. Please sign in again.'
            : 'Invalid or expired authentication token.',
        });
      }

      const userId = Number.parseInt(String(payload.sub), 10);
      if (!Number.isFinite(userId) || userId <= 0) {
        return res.status(401).json({ error: 'Invalid user claim in token.' });
      }

      const user = await authRepository.findUserById(userId);
      if (!user) {
        return res.status(401).json({ error: 'User account not found.' });
      }

      req.user = {
        id: user.id,
        name: user.name,
        email: user.email,
        photo_url: user.photo_url,
      };
      req.authTokenPayload = payload;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = { createAuthMiddleware };
