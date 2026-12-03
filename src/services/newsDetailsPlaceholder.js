/**
 * PLACEHOLDER: News Details Hydration Hook
 *
 * Since this auth module runs standalone without access to the existing web app's
 * `news` table, user endpoints return `news_id` placeholders from here.
 *
 * TODO (Backend Colleague):
 * Replace the body of `getNewsDetailsByIds` below to query your existing MySQL
 * `news` table using a parameterized `IN (...)` query, returning objects keyed or
 * matched by `news_id`.
 */
async function getNewsDetailsByIds(ids, _dbPool) {
  if (!Array.isArray(ids) || ids.length === 0) {
    return [];
  }

  const uniqueIds = Array.from(
    new Set(ids.map((id) => String(id ?? '').trim()).filter(Boolean))
  );

  // TODO: Replace this placeholder with a real MySQL query once plugged into the existing DB:
  //
  // const placeholders = uniqueIds.map(() => '?').join(', ');
  // const [rows] = await _dbPool.execute(
  //   `SELECT id AS news_id, title, slug, summary, image_url, category, published_at
  //    FROM news
  //    WHERE id IN (${placeholders})`,
  //   uniqueIds
  // );
  // return rows.map((row) => ({
  //   news_id: String(row.news_id),
  //   title: row.title,
  //   slug: row.slug,
  //   summary: row.summary,
  //   image_url: row.image_url,
  //   category: row.category,
  //   published_at: row.published_at,
  // }));

  return uniqueIds.map((id) => ({
    news_id: id,
  }));
}

module.exports = { getNewsDetailsByIds };
