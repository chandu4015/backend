# Backend Colleague Handover Guide (`backend-auth`)

This folder (`backend-auth/`) is a **self-contained Node.js + Express + MySQL module** that implements:
- Google ID Token verification (`POST /auth/google`) & app JWT session issuance/logout (`GET /auth/me`, `POST /auth/logout`)
- User-scoped features (`POST/DELETE /news/:id/save`, `GET /me/saved`, `POST /news/:id/comments`, public `GET /news/:id/comments`, `GET /me/comments`, `POST /news/:id/view`, `GET /me/history`)
- Guest-friendly design (does not block news reading and leaves your existing `news` table untouched)

---

## 1. Copying the Module into the Web Application Backend

Copy the entire `backend-auth/` directory into your existing backend repository (or run it as a standalone service behind your HTTPS reverse proxy).

### Option A: Mount inside an existing Express app

1. Merge the dependencies in `backend-auth/package.json` into your backend `package.json` (`cors`, `dotenv`, `express`, `google-auth-library`, `helmet`, `jsonwebtoken`, `mysql2`), or run `npm install` inside `backend-auth/`.
2. Mount `createAuthModuleRouter` in your Express entry file:

```js
const { createAuthModuleRouter } = require('./backend-auth/src');

// Optional: reuse your existing mysql2/promise pool or let the module create one from .env
const authModule = createAuthModuleRouter({
  // dbPool: existingMysqlPool, // optional
});

app.use('/api/mobile', authModule.router);
```

> **Note:** If you mount under a prefix such as `/api/mobile`, update `EXPO_PUBLIC_AUTH_API_URL` in the mobile app's `.env` / `src/config/appConfig.ts` to match (for example `https://api.yourdomain.com/api/mobile`). If mounted at root `/`, no mobile path changes are needed.

### Option B: Run standalone behind HTTPS (Nginx / Caddy / Cloud LB)

```bash
cd backend-auth
npm install
cp .env.example .env
# Edit .env with production MySQL credentials, GOOGLE_WEB_CLIENT_ID, and JWT_SECRET
npm run migrate
npm start
```

Set `TRUST_PROXY=true` and `NODE_ENV=production` in `.env` when running behind an HTTPS reverse proxy.

> **Local test vs production note:** `npm run dev:test` starts an in-memory local test server (no MySQL required) for quick device smoke testing before integration. Always use `npm start` (or mount `createAuthModuleRouter()`) in production and set `EXPO_PUBLIC_AUTH_API_URL` to your `https://` domain before building a production mobile app.

---

## 2. Environment Variables (`.env`)

Update `backend-auth/.env` (never commit `.env` to Git):

| Variable | What to set for production |
| --- | --- |
| `PORT` | Port for standalone server (e.g. `4000`) |
| `NODE_ENV` | `production` |
| `CORS_ORIGIN` | Allowed origins (comma-separated URLs or `*` for native mobile clients) |
| `TRUST_PROXY` | `true` behind Nginx/ALB/Cloudflare HTTPS termination |
| `DB_HOST` | Hostname/IP of the existing web application's MySQL server |
| `DB_PORT` | MySQL port (usually `3306`) |
| `DB_USER` | MySQL username with `SELECT`, `INSERT`, `UPDATE`, `DELETE` privileges (plus `CREATE`/`ALTER` when migrating) |
| `DB_PASSWORD` | MySQL user password |
| `DB_NAME` | Existing web application's MySQL database name |
| `DB_CONNECTION_LIMIT` | Pool size (default `10`) |
| `GOOGLE_WEB_CLIENT_ID` | **Web application** OAuth 2.0 Client ID (`*.apps.googleusercontent.com`) from Google Cloud Console |
| `JWT_SECRET` | Strong random secret (at least 32 chars; e.g. `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`) |
| `JWT_EXPIRES_IN` | JWT lifetime (default `7d`) |

---

## 3. Running `schema.sql` and Optional News Foreign Keys

### Step A: Create the 4 new auth & user tables

`schema.sql` uses `utf8mb4` (`utf8mb4_unicode_ci`) and creates **only**:
- `users`
- `saved_news`
- `comments`
- `viewed_news`

It does **NOT** create or alter any `news` table. Run it against the target database using either:

```bash
mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" -p "$DB_NAME" < backend-auth/schema.sql
```

Or using the Node migration runner (tracks execution in `auth_schema_migrations`):

```bash
cd backend-auth
npm run migrate
```

### Step B (Optional): Add Foreign Keys to Your Real `news` Table

First inspect your real news table's primary key type (`SHOW CREATE TABLE <REAL_NEWS_TABLE>;`):
- If `<REAL_NEWS_PK>` is `VARCHAR(...)`, ensure length/charset match `VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`.
- If `<REAL_NEWS_PK>` is numeric (e.g. `INT UNSIGNED` or `BIGINT UNSIGNED`), modify `news_id` to match that exact integer type **before** adding the foreign key constraints.

Then replace `<REAL_NEWS_TABLE>` and `<REAL_NEWS_PK>` and execute:

```sql
-- Example ONLY if <REAL_NEWS_PK> is BIGINT UNSIGNED (skip if it is VARCHAR(128)):
-- ALTER TABLE saved_news MODIFY COLUMN news_id BIGINT UNSIGNED NOT NULL;
-- ALTER TABLE comments MODIFY COLUMN news_id BIGINT UNSIGNED NOT NULL;
-- ALTER TABLE viewed_news MODIFY COLUMN news_id BIGINT UNSIGNED NOT NULL;

ALTER TABLE saved_news
  ADD CONSTRAINT fk_saved_news_article
  FOREIGN KEY (news_id) REFERENCES `<REAL_NEWS_TABLE>` (`<REAL_NEWS_PK>`)
  ON DELETE CASCADE;

ALTER TABLE comments
  ADD CONSTRAINT fk_comments_article
  FOREIGN KEY (news_id) REFERENCES `<REAL_NEWS_TABLE>` (`<REAL_NEWS_PK>`)
  ON DELETE CASCADE;

ALTER TABLE viewed_news
  ADD CONSTRAINT fk_viewed_news_article
  FOREIGN KEY (news_id) REFERENCES `<REAL_NEWS_TABLE>` (`<REAL_NEWS_PK>`)
  ON DELETE CASCADE;
```

---

## 4. Filling in `getNewsDetailsByIds(ids, dbPool)`

Currently `GET /me/saved`, `GET /me/comments`, and `GET /me/history` call `getNewsDetailsByIds(ids, dbPool)` in `backend-auth/src/services/newsDetailsPlaceholder.js`, which deduplicates IDs and returns `[{ news_id }]`.

Open `backend-auth/src/services/newsDetailsPlaceholder.js` and replace the placeholder body with a **parameterized** query against your real news table:

```js
async function getNewsDetailsByIds(ids, dbPool) {
  if (!Array.isArray(ids) || ids.length === 0) {
    return [];
  }

  const uniqueIds = Array.from(
    new Set(ids.map((id) => String(id ?? '').trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) {
    return [];
  }

  const placeholders = uniqueIds.map(() => '?').join(', ');
  const [rows] = await dbPool.execute(
    `SELECT id AS news_id, title, slug, summary, image_url, category, published_at
     FROM <REAL_NEWS_TABLE>
     WHERE <REAL_NEWS_PK> IN (${placeholders})`,
    uniqueIds
  );

  return rows.map((row) => ({
    news_id: String(row.news_id),
    title: row.title,
    slug: row.slug,
    summary: row.summary,
    image_url: row.image_url,
    category: row.category,
    published_at: row.published_at,
  }));
}
```

The mobile app (`src/services/userFeaturesService.ts` and `src/components/account/ActivityScreens.tsx`) automatically reads `title`, `slug`, `summary`, `image_url`, `category`, `published_at`, and `news.title` when present, and falls back to `news_id` when omitted.

---

## 5. Google OAuth & JWT Configuration Notes

1. `GOOGLE_WEB_CLIENT_ID` in `backend-auth/.env` **MUST** match the **Web application** OAuth client ID configured in `mobile` (`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`). `OAuth2Client.verifyIdToken()` rejects tokens whose `aud` claim does not equal `GOOGLE_WEB_CLIENT_ID`.
2. In single-instance deployments, `POST /auth/logout` revokes tokens immediately via an in-memory `jti` map (`src/services/jwtService.js`). If you scale horizontally to multiple Node processes behind a load balancer, replace the in-memory `revokedJtis` `Map` in `src/services/jwtService.js` with a shared Redis key store (`SET revoked:jti:<jti> 1 EX <ttl>`).

---

## 6. Complete API Endpoint Reference

Authenticated endpoints require header:
`Authorization: Bearer <jwt_token>`

All protected routes extract `req.user.id` strictly from the verified JWT (never from query/body parameters).

### 1. Health Check (Public)
- **`GET /health`**
- **200 Response**:
```json
{
  "status": "ok",
  "service": "ntoday-auth-module",
  "database": "connected",
  "timestamp": "2026-12-03T07:50:00.000Z"
}
```
- **503 Response (DB unreachable)**:
```json
{
  "status": "degraded",
  "service": "ntoday-auth-module",
  "database": "unavailable",
  "timestamp": "2026-12-03T07:50:00.000Z"
}
```

### 2. Google Sign-In (Public)
- **`POST /auth/google`**
- **Request Body**:
```json
{
  "idToken": "eyJhbGciOiJSUzI1NiIsImtpZCI6..."
}
```
- **200 Response**:
```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "expiresIn": "7d",
  "user": {
    "id": 1,
    "name": "Alice Reader",
    "email": "alice@example.com",
    "photo_url": "https://lh3.googleusercontent.com/..."
  }
}
```
- **Errors**: `400` missing `idToken`, `401` invalid/expired Google token or `aud` mismatch, `500` missing `GOOGLE_WEB_CLIENT_ID`.

### 3. Current User Profile (Protected)
- **`GET /auth/me`**
- **200 Response**:
```json
{
  "user": {
    "id": 1,
    "name": "Alice Reader",
    "email": "alice@example.com",
    "photo_url": "https://lh3.googleusercontent.com/...",
    "created_at": "2026-12-03T07:45:00.000Z",
    "last_login_at": "2026-12-03T07:50:00.000Z"
  }
}
```
- **Errors**: `401` missing, malformed, expired, or logged-out JWT.

### 4. Logout (Protected)
- **`POST /auth/logout`**
- **200 Response**:
```json
{
  "success": true,
  "message": "Logged out successfully."
}
```

### 5. Save News Article (Protected)
- **`POST /news/:id/save`**
- **201 / 200 Response** (`201` newly saved, `200` already saved):
```json
{
  "saved": true,
  "news_id": "42"
}
```

### 6. Unsave News Article (Protected)
- **`DELETE /news/:id/save`**
- **200 Response**:
```json
{
  "saved": false,
  "news_id": "42"
}
```
- **404 Response (not saved by current user)**:
```json
{
  "error": "Saved news item not found."
}
```

### 7. List Current User's Saved News (Protected)
- **`GET /me/saved`**
- **200 Response (before `getNewsDetailsByIds` is wired)**:
```json
{
  "items": [
    {
      "news_id": "42",
      "saved_at": "2026-12-03T07:52:00.000Z"
    }
  ]
}
```

### 8. Post Comment on News Article (Protected)
- **`POST /news/:id/comments`**
- **Request Body**:
```json
{
  "comment_text": "Very informative update!"
}
```
- **201 Response**:
```json
{
  "comment": {
    "id": 12,
    "user_id": 1,
    "news_id": "42",
    "comment_text": "Very informative update!",
    "user_name": "Alice Reader",
    "user_photo_url": "https://lh3.googleusercontent.com/...",
    "created_at": "2026-12-03T07:53:00.000Z",
    "updated_at": "2026-12-03T07:53:00.000Z"
  }
}
```
- **400 Response**: empty or >2000 char `comment_text`.

### 9. Read Article Comments (**PUBLIC — Guests Allowed**)
- **`GET /news/:id/comments`**
- **200 Response**:
```json
{
  "news_id": "42",
  "comments": [
    {
      "id": 12,
      "user_id": 1,
      "news_id": "42",
      "comment_text": "Very informative update!",
      "user_name": "Alice Reader",
      "user_photo_url": "https://lh3.googleusercontent.com/...",
      "created_at": "2026-12-03T07:53:00.000Z",
      "updated_at": "2026-12-03T07:53:00.000Z"
    }
  ]
}
```

### 10. List Current User's Comments (Protected)
- **`GET /me/comments`**
- **200 Response**:
```json
{
  "items": [
    {
      "id": 12,
      "user_id": 1,
      "news_id": "42",
      "comment_text": "Very informative update!",
      "created_at": "2026-12-03T07:53:00.000Z",
      "updated_at": "2026-12-03T07:53:00.000Z",
      "news": {
        "news_id": "42"
      }
    }
  ]
}
```

### 11. Record News View (Protected)
- **`POST /news/:id/view`**
- **201 Response**:
```json
{
  "news_id": "42",
  "viewed": true,
  "viewed_at": "2026-12-03T07:55:00.000Z"
}
```

### 12. List Current User's Viewed History (Protected)
- **`GET /me/history`**
- **200 Response**:
```json
{
  "items": [
    {
      "news_id": "42",
      "viewed_at": "2026-12-03T07:55:00.000Z"
    }
  ]
}
```

---

## 7. Direct App Deep Linking on `https://ntodaynews.com/news/:id`

Shared WhatsApp/social links from the mobile app use `https://ntodaynews.com/news/<id>` (configured in the mobile app's `app.json` with `autoVerify: true`). When tapped:
- **If the app IS installed:** Android opens `com.ntodaynews.app` directly to `/news/<id>` (never opening a browser).
- **If the app is NOT installed:** It must go straight to **Google Play Store** (`https://play.google.com/store/apps/details?id=com.ntodaynews.app`), **not** the web article.

To enable this on `ntodaynews.com`, configure these 2 items on the website server:

1. **Host Digital Asset Links at `https://ntodaynews.com/.well-known/assetlinks.json`** (served as `Content-Type: application/json`):
```json
[
  {
    "relation": [
      "delegate_permission/common.handle_all_urls"
    ],
    "target": {
      "namespace": "android_app",
      "package_name": "com.ntodaynews.app",
      "sha256_cert_fingerprints": [
        "A6:E8:3D:A4:A7:AA:F6:81:C5:BB:B2:36:FE:F7:19:82:89:CD:AD:01:F3:05:FD:1C:5C:D5:CF:B6:4A:1F:D4:D5"
      ]
    }
  }
]
```
*(If deploying later to Google Play Store with Play App Signing, also add Play Console's App Signing SHA-256 fingerprint to the `sha256_cert_fingerprints` array.)*

2. **Redirect `GET /news/:id` on `ntodaynews.com` straight to App / Google Play Store** (no web application page):
   - **Simple Nginx / Server HTTP 302 redirect** (since installed Android phones skip the browser completely via `assetlinks.json`, anyone hitting `/news/:id` in Chrome does not have the app installed and goes straight to Play Store):
     ```nginx
     location ~ ^/news/(.+)$ {
       return 302 https://play.google.com/store/apps/details?id=com.ntodaynews.app;
     }
     ```
   - **OR smart launcher HTML / Express handler** (rescues WhatsApp's built-in browser too: tries launching `com.ntodaynews.app` via `intent://` first, and immediately falls back to Google Play Store if not installed):
     ```js
     app.get('/news/:id', (req, res) => {
       const id = encodeURIComponent(req.params.id || '');
       const playStoreUrl = 'https://play.google.com/store/apps/details?id=com.ntodaynews.app';
       const ua = String(req.headers['user-agent'] || '');

       if (/Android/i.test(ua)) {
         const intentUrl =
           `intent://news/${id}#Intent;scheme=ntoday;package=com.ntodaynews.app;` +
           `S.browser_fallback_url=${encodeURIComponent(playStoreUrl)};end`;
         return res.redirect(302, intentUrl);
       }

       return res.redirect(302, playStoreUrl);
     });
     ```

