const mysql = require('mysql2/promise');

/**
 * Creates a parameterized MySQL connection pool using values from .env.
 * Keeping pool creation in a factory lets a host backend either use this pool
 * directly or pass its own existing mysql2 pool into the auth module.
 */
function createDatabasePool(dbConfig) {
  return mysql.createPool({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    database: dbConfig.database,
    waitForConnections: true,
    connectionLimit: dbConfig.connectionLimit || 10,
    queueLimit: 0,
    charset: 'utf8mb4',
    timezone: 'Z',
  });
}

/**
 * Lightweight connectivity check used by GET /health.
 */
async function checkDatabaseHealth(pool) {
  const [rows] = await pool.execute('SELECT 1 AS ok');
  return Array.isArray(rows) && rows.length > 0 && rows[0].ok === 1;
}

module.exports = {
  createDatabasePool,
  checkDatabaseHealth,
};
