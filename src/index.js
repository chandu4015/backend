const express = require('express');
const { loadEnvConfig } = require('./config/env');
const { createDatabasePool } = require('./config/db');
const { createTokenService } = require('./services/jwtService');
const { createGoogleTokenVerifier } = require('./services/googleVerifier');
const { createAuthRepository } = require('./repositories/authRepository');
const { createUserFeaturesRepository } = require('./repositories/userFeaturesRepository');
const { createAuthMiddleware } = require('./middleware/authMiddleware');
const { createHealthRoutes } = require('./routes/healthRoutes');
const { createAuthRoutes } = require('./routes/authRoutes');
const { createUserFeaturesRoutes } = require('./routes/userFeaturesRoutes');

/**
 * Self-contained mountable Express router for the auth & user-features module.
 * Can be mounted inside an existing Express application (e.g. `app.use('/api', router)`)
 * or run standalone via `src/server.js`.
 */
function createAuthModuleRouter(options = {}) {
  const config = options.config || loadEnvConfig();
  const dbPool = options.dbPool || createDatabasePool(config.db);

  const tokenService = options.tokenService || createTokenService(config);
  const authRepository = options.authRepository || createAuthRepository(dbPool);
  const userFeaturesRepository =
    options.userFeaturesRepository || createUserFeaturesRepository(dbPool);
  const verifyGoogleIdToken =
    options.verifyGoogleIdToken || createGoogleTokenVerifier(config.googleWebClientId);
  const requireAuth =
    options.requireAuth || createAuthMiddleware({ tokenService, authRepository });

  const router = express.Router();
  router.use(express.json({ limit: '64kb' }));

  router.use(
    createHealthRoutes({
      dbPool,
      checkHealth: options.checkHealth,
    })
  );

  router.use(
    createAuthRoutes({
      verifyGoogleIdToken,
      authRepository,
      tokenService,
      requireAuth,
    })
  );

  router.use(
    createUserFeaturesRoutes({
      userFeaturesRepository,
      requireAuth,
      dbPool,
      resolveNewsDetails: options.resolveNewsDetails,
    })
  );

  return {
    router,
    dbPool,
    config,
    requireAuth,
    tokenService,
    authRepository,
    userFeaturesRepository,
  };
}

module.exports = {
  createAuthModuleRouter,
  loadEnvConfig,
  createDatabasePool,
};
