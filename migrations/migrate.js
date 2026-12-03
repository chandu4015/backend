const mysql = require('mysql2/promise');
const { loadEnvConfig } = require('../src/config/env');
const migration001 = require('./001_init_auth_tables');

const MIGRATIONS = [migration001];

/**
 * Runs pending SQL migrations idempotently against the configured MySQL database.
 * Creates the target database if missing (when user privileges permit).
 */
async function runMigrations({ direction = 'up' } = {}) {
  const config = loadEnvConfig();

  // Connect without database first so local dev database can be created if missing
  const bootstrapConn = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    charset: 'utf8mb4',
  });

  try {
    await bootstrapConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.db.database.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await bootstrapConn.end();
  }

  const conn = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    charset: 'utf8mb4',
  });

  try {
    await conn.query(`
      CREATE TABLE IF NOT EXISTS auth_schema_migrations (
        id VARCHAR(128) NOT NULL,
        applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    if (direction === 'down') {
      for (const mig of [...MIGRATIONS].reverse()) {
        console.log(`[migrate] Reverting ${mig.id}...`);
        await mig.down(conn);
        await conn.execute('DELETE FROM auth_schema_migrations WHERE id = ?', [mig.id]);
      }
      return;
    }

    const [appliedRows] = await conn.query('SELECT id FROM auth_schema_migrations');
    const appliedSet = new Set(appliedRows.map((r) => r.id));

    for (const mig of MIGRATIONS) {
      if (appliedSet.has(mig.id)) {
        console.log(`[migrate] Already applied: ${mig.id}`);
        continue;
      }
      console.log(`[migrate] Applying ${mig.id}...`);
      await mig.up(conn);
      await conn.execute('INSERT INTO auth_schema_migrations (id) VALUES (?)', [mig.id]);
      console.log(`[migrate] Applied ${mig.id}`);
    }
  } finally {
    await conn.end();
  }
}

if (require.main === module) {
  const direction = process.argv.includes('--down') ? 'down' : 'up';
  runMigrations({ direction })
    .then(() => {
      console.log('[migrate] Done.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[migrate] Failed:', err.message);
      process.exit(1);
    });
}

module.exports = { runMigrations };
