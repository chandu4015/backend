/**
 * Parameterized MySQL repository for user accounts.
 * Uses only the `users` table (never touches any external `news` table).
 */
function createAuthRepository(dbPool) {
  function mapUserRow(row) {
    if (!row) return null;
    return {
      id: Number(row.id),
      google_id: row.google_id,
      name: row.name,
      email: row.email,
      photo_url: row.photo_url || null,
      created_at: row.created_at,
      last_login_at: row.last_login_at,
    };
  }

  async function findUserById(userId) {
    const [rows] = await dbPool.execute(
      'SELECT id, google_id, email, name, photo_url, created_at, last_login_at FROM users WHERE id = ? LIMIT 1',
      [userId]
    );
    return mapUserRow(rows[0]);
  }

  async function findOrCreateGoogleUser({ googleId, email, name, photoUrl }) {
    const [existingRows] = await dbPool.execute(
      'SELECT id, google_id, email, name, photo_url, created_at, last_login_at FROM users WHERE google_id = ? OR email = ? LIMIT 1',
      [googleId, email]
    );

    if (existingRows.length > 0) {
      const existing = existingRows[0];
      await dbPool.execute(
        'UPDATE users SET google_id = ?, email = ?, name = ?, photo_url = ?, last_login_at = CURRENT_TIMESTAMP(3) WHERE id = ?',
        [googleId, email, name, photoUrl || null, existing.id]
      );
      return await findUserById(existing.id);
    }

    const [insertResult] = await dbPool.execute(
      'INSERT INTO users (google_id, email, name, photo_url, created_at, last_login_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))',
      [googleId, email, name, photoUrl || null]
    );
    return await findUserById(insertResult.insertId);
  }

  return {
    findUserById,
    findOrCreateGoogleUser,
  };
}

module.exports = { createAuthRepository };
