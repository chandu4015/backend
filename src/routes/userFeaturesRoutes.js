const express = require('express');
const { getNewsDetailsByIds } = require('../services/newsDetailsPlaceholder');

function parseNewsId(rawId) {
  const cleaned = typeof rawId === 'string' ? rawId.trim() : '';
  if (!cleaned || cleaned.length > 128 || /\s/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function mapDetailsById(detailsList) {
  const byId = new Map();
  for (const item of detailsList || []) {
    if (item && item.news_id !== undefined && item.news_id !== null) {
      byId.set(String(item.news_id), item);
    }
  }
  return byId;
}

/**
 * User feature routes:
 *   POST   /news/:id/save      (protected)
 *   DELETE /news/:id/save      (protected)
 *   GET    /me/saved           (protected)
 *   POST   /news/:id/comments  (protected)
 *   GET    /news/:id/comments  (PUBLIC - guests can read comments)
 *   GET    /me/comments        (protected)
 *   POST   /news/:id/view      (protected)
 *   GET    /me/history         (protected)
 */
function createUserFeaturesRoutes({
  userFeaturesRepository,
  requireAuth,
  dbPool,
  resolveNewsDetails = getNewsDetailsByIds,
}) {
  const router = express.Router();

  router.post('/news/:id/save', requireAuth, async (req, res, next) => {
    try {
      const newsId = parseNewsId(req.params.id);
      if (!newsId) {
        return res.status(400).json({ error: 'Invalid news id.' });
      }

      const result = await userFeaturesRepository.saveNews(req.user.id, newsId);
      return res.status(result.alreadySaved ? 200 : 201).json({
        saved: true,
        news_id: result.news_id,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/news/:id/save', requireAuth, async (req, res, next) => {
    try {
      const newsId = parseNewsId(req.params.id);
      if (!newsId) {
        return res.status(400).json({ error: 'Invalid news id.' });
      }

      const deleted = await userFeaturesRepository.unsaveNews(req.user.id, newsId);
      if (!deleted) {
        return res.status(404).json({ error: 'Saved news item not found.' });
      }

      return res.status(200).json({
        saved: false,
        news_id: newsId,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me/saved', requireAuth, async (req, res, next) => {
    try {
      const savedRows = await userFeaturesRepository.getSavedNews(req.user.id);
      const ids = savedRows.map((row) => row.news_id);
      const details = await resolveNewsDetails(ids, dbPool);
      const detailsMap = mapDetailsById(details);

      const items = savedRows.map((row) => ({
        ...(detailsMap.get(row.news_id) || { news_id: row.news_id }),
        news_id: row.news_id,
        saved_at: row.saved_at,
      }));

      return res.status(200).json({ items });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/news/:id/comments', requireAuth, async (req, res, next) => {
    try {
      const newsId = parseNewsId(req.params.id);
      if (!newsId) {
        return res.status(400).json({ error: 'Invalid news id.' });
      }

      const rawText =
        typeof req.body?.comment_text === 'string'
          ? req.body.comment_text
          : typeof req.body?.text === 'string'
          ? req.body.text
          : '';
      const commentText = rawText.trim();

      if (!commentText) {
        return res.status(400).json({ error: 'comment_text is required.' });
      }
      if (commentText.length > 2000) {
        return res.status(400).json({ error: 'comment_text must be 2000 characters or less.' });
      }

      const comment = await userFeaturesRepository.addComment(
        req.user.id,
        newsId,
        commentText
      );
      return res.status(201).json({ comment });
    } catch (err) {
      return next(err);
    }
  });

  // PUBLIC: Guests can read comments without logging in
  router.get('/news/:id/comments', async (req, res, next) => {
    try {
      const newsId = parseNewsId(req.params.id);
      if (!newsId) {
        return res.status(400).json({ error: 'Invalid news id.' });
      }

      const comments = await userFeaturesRepository.getCommentsByNewsId(newsId);
      return res.status(200).json({ news_id: newsId, comments });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me/comments', requireAuth, async (req, res, next) => {
    try {
      const userComments = await userFeaturesRepository.getCommentsByUserId(req.user.id);
      const ids = userComments.map((c) => c.news_id);
      const details = await resolveNewsDetails(ids, dbPool);
      const detailsMap = mapDetailsById(details);

      const items = userComments.map((comment) => ({
        ...comment,
        news: detailsMap.get(comment.news_id) || { news_id: comment.news_id },
      }));

      return res.status(200).json({ items });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/news/:id/view', requireAuth, async (req, res, next) => {
    try {
      const newsId = parseNewsId(req.params.id);
      if (!newsId) {
        return res.status(400).json({ error: 'Invalid news id.' });
      }

      const result = await userFeaturesRepository.recordNewsView(req.user.id, newsId);
      return res.status(201).json(result);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me/history', requireAuth, async (req, res, next) => {
    try {
      const historyRows = await userFeaturesRepository.getViewedHistory(req.user.id);
      const ids = historyRows.map((row) => row.news_id);
      const details = await resolveNewsDetails(ids, dbPool);
      const detailsMap = mapDetailsById(details);

      const items = historyRows.map((row) => ({
        ...(detailsMap.get(row.news_id) || { news_id: row.news_id }),
        news_id: row.news_id,
        viewed_at: row.viewed_at,
      }));

      return res.status(200).json({ items });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = { createUserFeaturesRoutes };
