/**
 * Parameterized MySQL repository for user features:
 *   - saved_news
 *   - comments
 *   - viewed_news
 *
 * Strictly scopes user mutations/reads to the authenticated `userId` from the JWT.
 * Never queries or modifies any external `news` table directly.
 */
function createUserFeaturesRepository(dbPool) {
  async function saveNews(userId, newsId) {
    const [result] = await dbPool.execute(
      'INSERT IGNORE INTO saved_news (user_id, news_id, created_at) VALUES (?, ?, CURRENT_TIMESTAMP(3))',
      [userId, newsId]
    );
    return {
      news_id: newsId,
      saved: true,
      alreadySaved: result.affectedRows === 0,
    };
  }

  async function unsaveNews(userId, newsId) {
    const [result] = await dbPool.execute(
      'DELETE FROM saved_news WHERE user_id = ? AND news_id = ?',
      [userId, newsId]
    );
    return result.affectedRows > 0;
  }

  async function getSavedNews(userId) {
    const [rows] = await dbPool.execute(
      'SELECT news_id, created_at FROM saved_news WHERE user_id = ? ORDER BY created_at DESC',
      [userId]
    );
    return rows.map((r) => ({
      news_id: String(r.news_id),
      saved_at: r.created_at,
    }));
  }

  async function addComment(userId, newsId, commentText) {
    const [insertResult] = await dbPool.execute(
      'INSERT INTO comments (user_id, news_id, comment_text, created_at, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))',
      [userId, newsId, commentText]
    );

    const [rows] = await dbPool.execute(
      `SELECT c.id, c.user_id, c.news_id, c.comment_text, c.created_at, c.updated_at,
              u.name AS user_name, u.photo_url AS user_photo_url
       FROM comments c
       INNER JOIN users u ON u.id = c.user_id
       WHERE c.id = ? LIMIT 1`,
      [insertResult.insertId]
    );

    const row = rows[0];
    return row
      ? {
          id: Number(row.id),
          user_id: Number(row.user_id),
          news_id: String(row.news_id),
          comment_text: row.comment_text,
          user_name: row.user_name,
          user_photo_url: row.user_photo_url || null,
          created_at: row.created_at,
          updated_at: row.updated_at,
        }
      : null;
  }

  async function getCommentsByNewsId(newsId) {
    const [rows] = await dbPool.execute(
      `SELECT c.id, c.user_id, c.news_id, c.comment_text, c.created_at, c.updated_at,
              u.name AS user_name, u.photo_url AS user_photo_url
       FROM comments c
       INNER JOIN users u ON u.id = c.user_id
       WHERE c.news_id = ?
       ORDER BY c.created_at DESC`,
      [newsId]
    );

    return rows.map((row) => ({
      id: Number(row.id),
      user_id: Number(row.user_id),
      news_id: String(row.news_id),
      comment_text: row.comment_text,
      user_name: row.user_name,
      user_photo_url: row.user_photo_url || null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));
  }

  async function getCommentsByUserId(userId) {
    const [rows] = await dbPool.execute(
      `SELECT id, user_id, news_id, comment_text, created_at, updated_at
       FROM comments
       WHERE user_id = ?
       ORDER BY created_at DESC`,
      [userId]
    );

    return rows.map((row) => ({
      id: Number(row.id),
      user_id: Number(row.user_id),
      news_id: String(row.news_id),
      comment_text: row.comment_text,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));
  }

  async function recordNewsView(userId, newsId) {
    const [insertResult] = await dbPool.execute(
      'INSERT INTO viewed_news (user_id, news_id, viewed_at) VALUES (?, ?, CURRENT_TIMESTAMP(3))',
      [userId, newsId]
    );
    const [rows] = await dbPool.execute(
      'SELECT id, news_id, viewed_at FROM viewed_news WHERE id = ? LIMIT 1',
      [insertResult.insertId]
    );
    return {
      news_id: newsId,
      viewed: true,
      viewed_at: rows[0]?.viewed_at || new Date().toISOString(),
    };
  }

  async function getViewedHistory(userId) {
    const [rows] = await dbPool.execute(
      `SELECT news_id, MAX(viewed_at) AS viewed_at
       FROM viewed_news
       WHERE user_id = ?
       GROUP BY news_id
       ORDER BY viewed_at DESC`,
      [userId]
    );
    return rows.map((r) => ({
      news_id: String(r.news_id),
      viewed_at: r.viewed_at,
    }));
  }

  return {
    saveNews,
    unsaveNews,
    getSavedNews,
    addComment,
    getCommentsByNewsId,
    getCommentsByUserId,
    recordNewsView,
    getViewedHistory,
  };
}

module.exports = { createUserFeaturesRepository };
