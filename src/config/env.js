const path = require('path');
const dotenv = require('dotenv');

// Load .env from backend-auth root without overriding already-set process env vars
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function parseBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return String(value).toLowerCase() === 'true';
}

function parseInteger(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Validates and returns runtime configuration strictly from environment variables.
 * Never hardcode secrets in source code.
 */
function loadEnvConfig(overrides = {}) {
  const merged = { ...process.env, ...overrides };

  const nodeEnv = merged.NODE_ENV || 'development';
  const port = parseInteger(merged.PORT, 4000);
  const dbPort = parseInteger(merged.DB_PORT, 3306);
  const dbConnectionLimit = parseInteger(merged.DB_CONNECTION_LIMIT, 10);

  const jwtSecret = (merged.JWT_SECRET || '').trim();
  const googleWebClientId = (merged.GOOGLE_WEB_CLIENT_ID || '').trim();

  if (!jwtSecret || jwtSecret.length < 16) {
    throw new Error(
      'Missing or weak JWT_SECRET environment variable (minimum 16 characters required).'
    );
  }

  return {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    port,
    corsOrigin: merged.CORS_ORIGIN || '*',
    trustProxy: parseBoolean(merged.TRUST_PROXY, false),
    db: {
      host: (merged.DB_HOST || '127.0.0.1').trim(),
      port: dbPort,
      user: (merged.DB_USER || 'root').trim(),
      password: merged.DB_PASSWORD ?? '',
      database: (merged.DB_NAME || 'ntoday_auth_dev').trim(),
      connectionLimit: dbConnectionLimit,
    },
    googleWebClientId,
    jwtSecret,
    jwtExpiresIn: (merged.JWT_EXPIRES_IN || '7d').trim(),
  };
}

module.exports = { loadEnvConfig };
