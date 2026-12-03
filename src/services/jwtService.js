const crypto = require('crypto');
const jwt = require('jsonwebtoken');

/**
 * In-memory JTI revocation store with expiration pruning.
 * Enables immediate server-side token invalidation on POST /auth/logout without
 * adding extra tables outside the core schema.sql specification.
 */
function createTokenService(config) {
  const revokedJtis = new Map();

  function pruneExpired() {
    const nowSec = Math.floor(Date.now() / 1000);
    for (const [jti, exp] of revokedJtis.entries()) {
      if (exp <= nowSec) {
        revokedJtis.delete(jti);
      }
    }
  }

  function signAccessToken(user) {
    const jti = crypto.randomUUID();
    const token = jwt.sign(
      {
        sub: String(user.id),
        email: user.email,
        name: user.name,
        jti,
      },
      config.jwtSecret,
      {
        expiresIn: config.jwtExpiresIn,
        issuer: 'ntoday-auth',
        audience: 'ntoday-mobile',
      }
    );
    return { token, expiresIn: config.jwtExpiresIn };
  }

  function verifyAccessToken(token) {
    const payload = jwt.verify(token, config.jwtSecret, {
      issuer: 'ntoday-auth',
      audience: 'ntoday-mobile',
    });

    if (!payload || !payload.sub) {
      const err = new Error('Invalid token payload');
      err.statusCode = 401;
      throw err;
    }

    if (payload.jti && revokedJtis.has(payload.jti)) {
      const err = new Error('Token has been logged out');
      err.statusCode = 401;
      throw err;
    }

    return payload;
  }

  function revokeToken(payload) {
    pruneExpired();
    if (payload?.jti) {
      const fallbackExp = Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;
      revokedJtis.set(payload.jti, payload.exp || fallbackExp);
    }
  }

  return {
    signAccessToken,
    verifyAccessToken,
    revokeToken,
  };
}

module.exports = { createTokenService };
