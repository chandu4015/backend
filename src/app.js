const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { createAuthModuleRouter } = require('./index');

/**
 * Creates the standalone Express application (HTTPS-ready behind reverse proxy).
 */
function createApp(options = {}) {
  const { router, dbPool, config } = createAuthModuleRouter(options);
  const app = express();

  if (config.trustProxy) {
    app.set('trust proxy', 1);
  }

  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((s) => s.trim()),
      credentials: false,
    })
  );

  app.use('/', router);

  // Clean 404 fallback
  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  // Centralized error handler (never leaks internal stack traces or DB secrets)
  app.use((err, _req, res, _next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body' });
    }
    const statusCode = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
    const message =
      statusCode >= 500 && config.isProduction
        ? 'Internal server error'
        : err?.message || 'Internal server error';
    return res.status(statusCode).json({ error: message });
  });

  return { app, dbPool, config };
}

module.exports = { createApp };
