const { createApp } = require('./app');

const { app, dbPool, config } = createApp();

const server = app.listen(config.port, () => {
  console.log(
    `[ntoday-auth] Listening on http://localhost:${config.port} (env=${config.nodeEnv})`
  );
});

async function shutdown(signal) {
  console.log(`[ntoday-auth] Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    try {
      await dbPool.end();
    } catch {
      // ignore pool close errors during shutdown
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
