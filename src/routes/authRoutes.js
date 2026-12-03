const express = require('express');

/**
 * Auth routes:
 *   POST /auth/google — Verify Google ID token, upsert user, issue JWT
 *   GET  /auth/me     — Return current authenticated user profile (protected)
 *   POST /auth/logout — Invalidate current JWT session (protected)
 */
function createAuthRoutes({
  verifyGoogleIdToken,
  authRepository,
  tokenService,
  requireAuth,
}) {
  const router = express.Router();

  router.post('/auth/google', async (req, res, next) => {
    try {
      const idToken =
        typeof req.body?.idToken === 'string'
          ? req.body.idToken.trim()
          : typeof req.body?.id_token === 'string'
          ? req.body.id_token.trim()
          : '';

      if (!idToken) {
        return res.status(400).json({ error: 'A valid Google idToken is required.' });
      }

      const googleClaims = await verifyGoogleIdToken(idToken);
      const user = await authRepository.findOrCreateGoogleUser(googleClaims);
      const { token, expiresIn } = tokenService.signAccessToken(user);

      return res.status(200).json({
        token,
        expiresIn,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          photo_url: user.photo_url,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/auth/me', requireAuth, async (req, res, next) => {
    try {
      const user = await authRepository.findUserById(req.user.id);
      if (!user) {
        return res.status(401).json({ error: 'User account not found.' });
      }

      return res.status(200).json({
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          photo_url: user.photo_url,
          created_at: user.created_at,
          last_login_at: user.last_login_at,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/auth/logout', requireAuth, (req, res) => {
    tokenService.revokeToken(req.authTokenPayload);
    return res.status(200).json({
      success: true,
      message: 'Logged out successfully.',
    });
  });

  return router;
}

module.exports = { createAuthRoutes };
