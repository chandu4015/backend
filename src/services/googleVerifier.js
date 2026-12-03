const { OAuth2Client } = require('google-auth-library');

/**
 * Verifies a Google ID Token using Google's official google-auth-library.
 * Strictly validates that the token audience matches GOOGLE_WEB_CLIENT_ID from .env.
 */
function createGoogleTokenVerifier(googleWebClientId) {
  const client = new OAuth2Client(googleWebClientId);

  return async function verifyGoogleIdToken(idToken) {
    if (
      !googleWebClientId ||
      googleWebClientId.includes('your-google-web-client-id')
    ) {
      const err = new Error('GOOGLE_WEB_CLIENT_ID is not configured on the server');
      err.statusCode = 500;
      throw err;
    }

    try {
      const ticket = await client.verifyIdToken({
        idToken,
        audience: googleWebClientId,
      });

      const payload = ticket.getPayload();
      if (!payload || !payload.sub || !payload.email) {
        const err = new Error('Google token payload is missing required user claims');
        err.statusCode = 401;
        throw err;
      }

      if (payload.aud !== googleWebClientId) {
        const err = new Error('Google token audience mismatch');
        err.statusCode = 401;
        throw err;
      }

      return {
        googleId: String(payload.sub),
        email: String(payload.email).trim().toLowerCase(),
        name: String(payload.name || payload.email.split('@')[0] || 'Reader').trim(),
        photoUrl: payload.picture ? String(payload.picture).trim() : null,
      };
    } catch (err) {
      if (err?.statusCode) throw err;
      const authErr = new Error('Invalid or expired Google ID token');
      authErr.statusCode = 401;
      throw authErr;
    }
  };
}

module.exports = { createGoogleTokenVerifier };
