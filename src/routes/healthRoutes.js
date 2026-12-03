const express = require('express');
const { checkDatabaseHealth } = require('../config/db');

/**
 * Health check router (GET /health).
 * Reports service status and verifies MySQL connectivity via a safe SELECT 1 query.
 */
function createHealthRoutes({ dbPool, checkHealth }) {
  const router = express.Router();

  router.get('/health', async (_req, res) => {
    try {
      const dbOk = checkHealth
        ? await checkHealth()
        : dbPool
        ? await checkDatabaseHealth(dbPool)
        : false;

      if (!dbOk) {
        return res.status(503).json({
          status: 'degraded',
          service: 'ntoday-auth-module',
          database: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }

      return res.status(200).json({
        status: 'ok',
        service: 'ntoday-auth-module',
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      return res.status(503).json({
        status: 'error',
        service: 'ntoday-auth-module',
        database: 'error',
        message: process.env.NODE_ENV === 'production' ? 'Database health check failed' : err.message,
        timestamp: new Date().toISOString(),
      });
    }
  });

  return router;
}

module.exports = { createHealthRoutes };
