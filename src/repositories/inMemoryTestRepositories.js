/**
 * Shared in-memory repository implementing the same interface and per-user isolation
 * guarantees as `authRepository` + `userFeaturesRepository`.
 * Used by automated tests and `npm run dev:test` (local testing before MySQL is attached).
 */
function createInMemoryRepositories() {
  let nextUserId = 1;
  let nextCommentId = 1;
  const users = [];
  const savedNews = []; // { user_id, news_id, saved_at }
  const comments = []; // { id, user_id, news_id, comment_text, created_at, updated_at }
  const viewedNews = []; // { user_id, news_id, viewed_at }

  const authRepository = {
    async findUserById(userId) {
      const found = users.find((u) => u.id === Number(userId));
      return found ? { ...found } : null;
    },

    async findOrCreateGoogleUser({ googleId, email, name, photoUrl }) {
      const nowIso = new Date().toISOString();
      const existing = users.find((u) => u.google_id === googleId || u.email === email);
      if (existing) {
        existing.google_id = googleId;
        existing.email = email;
        existing.name = name;
        existing.photo_url = photoUrl || null;
        existing.last_login_at = new Date(Date.now() + 5).toISOString();
        return { ...existing };
      }

      const created = {
        id: nextUserId++,
        google_id: googleId,
        email,
        name,
        photo_url: photoUrl || null,
        created_at: nowIso,
        last_login_at: nowIso,
      };
      users.push(created);
      return { ...created };
    },
  };

  const userFeaturesRepository = {
    async saveNews(userId, newsId) {
      const uid = Number(userId);
      const nid = String(newsId);
      const already = savedNews.find((r) => r.user_id === uid && r.news_id === nid);
      if (already) {
        return { news_id: nid, saved: true, alreadySaved: true };
      }
      savedNews.unshift({
        user_id: uid,
        news_id: nid,
        saved_at: new Date().toISOString(),
      });
      return { news_id: nid, saved: true, alreadySaved: false };
    },

    async unsaveNews(userId, newsId) {
      const uid = Number(userId);
      const nid = String(newsId);
      const idx = savedNews.findIndex((r) => r.user_id === uid && r.news_id === nid);
      if (idx === -1) return false;
      savedNews.splice(idx, 1);
      return true;
    },

    async getSavedNews(userId) {
      const uid = Number(userId);
      return savedNews
        .filter((r) => r.user_id === uid)
        .map((r) => ({ news_id: r.news_id, saved_at: r.saved_at }));
    },

    async addComment(userId, newsId, commentText) {
      const uid = Number(userId);
      const nid = String(newsId);
      const owner = users.find((u) => u.id === uid);
      const nowIso = new Date().toISOString();
      const created = {
        id: nextCommentId++,
        user_id: uid,
        news_id: nid,
        comment_text: commentText,
        user_name: owner?.name || 'Reader',
        user_photo_url: owner?.photo_url || null,
        created_at: nowIso,
        updated_at: nowIso,
      };
      comments.unshift(created);
      return { ...created };
    },

    async getCommentsByNewsId(newsId) {
      const nid = String(newsId);
      return comments
        .filter((c) => c.news_id === nid)
        .map((c) => ({ ...c }));
    },

    async getCommentsByUserId(userId) {
      const uid = Number(userId);
      return comments
        .filter((c) => c.user_id === uid)
        .map((c) => ({
          id: c.id,
          user_id: c.user_id,
          news_id: c.news_id,
          comment_text: c.comment_text,
          created_at: c.created_at,
          updated_at: c.updated_at,
        }));
    },

    async recordNewsView(userId, newsId) {
      const uid = Number(userId);
      const nid = String(newsId);
      const nowIso = new Date().toISOString();
      viewedNews.push({ user_id: uid, news_id: nid, viewed_at: nowIso });
      return { news_id: nid, viewed: true, viewed_at: nowIso };
    },

    async getViewedHistory(userId) {
      const uid = Number(userId);
      const latestByNews = new Map();
      for (const row of viewedNews) {
        if (row.user_id !== uid) continue;
        latestByNews.set(row.news_id, row.viewed_at);
      }
      return Array.from(latestByNews.entries())
        .map(([news_id, viewed_at]) => ({ news_id, viewed_at }))
        .reverse();
    },
  };

  return { authRepository, userFeaturesRepository, users };
}

module.exports = { createInMemoryRepositories };
