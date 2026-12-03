const os = require('os');
const { createApp } = require('./app');
const { createInMemoryRepositories } = require('./repositories/inMemoryTestRepositories');

/**
 * Local run-and-test server (`npm run dev:test`):
 * Uses REAL Google ID token verification & JWT sessions from `.env` with an
 * in-memory store so you can test the mobile APK immediately before connecting
 * your colleague's MySQL database.
 */
function getLanIpv4Addresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }
  return addresses;
}

const repos = createInMemoryRepositories();
const { app, config } = createApp({
  dbPool: { execute: async () => [[], []] },
  authRepository: repos.authRepository,
  userFeaturesRepository: repos.userFeaturesRepository,
  checkHealth: async () => true,
});

const server = app.listen(config.port, '0.0.0.0', () => {
  const lanIps = getLanIpv4Addresses();
  console.log('');
  console.log('[ntoday-auth:dev-test] Running in LOCAL TEST MODE (in-memory store, real Google Auth + JWT).');
  console.log(`[ntoday-auth:dev-test] Health URL: http://localhost:${config.port}/health`);
  for (const ip of lanIps) {
    console.log(`[ntoday-auth:dev-test] Phone Wi-Fi URL: http://${ip}:${config.port}/health`);
  }
  console.log('[ntoday-auth:dev-test] Note: Data resets on restart. Use `npm start` when connecting real MySQL.');
  console.log('');
});

function shutdown(signal) {
  console.log(`[ntoday-auth:dev-test] Received ${signal}, stopping...`);
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
