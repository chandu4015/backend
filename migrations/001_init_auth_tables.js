const fs = require('fs');
const path = require('path');

/**
 * Migration 001: Creates users, saved_news, comments, and viewed_news tables.
 * Uses utf8mb4, indexes on user_id and news_id, and NO FK to any external news table.
 */
async function up(connection) {
  const schemaPath = path.resolve(__dirname, '../schema.sql');
  const rawSql = fs.readFileSync(schemaPath, 'utf8');

  // Split into individual DDL statements safely (stripping comments and empty lines)
  const statements = rawSql
    .split(/;\s*(?:\r?\n|$)/)
    .map((stmt) =>
      stmt
        .split(/\r?\n/)
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n')
        .trim()
    )
    .filter(Boolean);

  for (const statement of statements) {
    await connection.query(statement);
  }
}

async function down(connection) {
  await connection.query('DROP TABLE IF EXISTS viewed_news');
  await connection.query('DROP TABLE IF EXISTS comments');
  await connection.query('DROP TABLE IF EXISTS saved_news');
  await connection.query('DROP TABLE IF EXISTS users');
}

module.exports = {
  id: '001_init_auth_tables',
  up,
  down,
};
