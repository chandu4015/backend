const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');

const { createApp } = require('../src/app');
const { createTokenService } = require('../src/services/jwtService');
const { createGoogleTokenVerifier } = require('../src/services/googleVerifier');
const { getNewsDetailsByIds } = require('../src/services/newsDetailsPlaceholder');
const { createAuthRepository } = require('../src/repositories/authRepository');
const { createUserFeaturesRepository } = require('../src/repositories/userFeaturesRepository');
const { createInMemoryRepositories } = require('../src/repositories/inMemoryTestRepositories');

function buildTestHarness() {
  const repos = createInMemoryRepositories();
  const config = {
    nodeEnv: 'test',
    port: 0,
    googleWebClientId: 'test-web-client-id.apps.googleusercontent.com',
    jwtSecret: 'test-only-super-secret-key-min-32-chars!!',
    jwtExpiresIn: '7d',
    corsOrigin: '*',
    db: { host: 'localhost', port: 3306, user: 'root', password: '', database: 'test' },
  };

  const mockTokenProfiles = {
    'valid-google-token-user-a': {
      googleId: 'google-sub-alice',
      email: 'alice@example.com',
      name: 'Alice Reader',
      photoUrl: 'https://example.com/alice.png',
    },
    'valid-google-token-user-b': {
      googleId: 'google-sub-bob',
      email: 'bob@example.com',
      name: 'Bob Reader',
      photoUrl: 'https://example.com/bob.png',
    },
  };

  const verifyGoogleIdToken = async (idToken) => {
    const profile = mockTokenProfiles[idToken];
    if (!profile) {
      const err = new Error('Invalid or expired Google ID token');
      err.statusCode = 401;
      throw err;
    }
    return profile;
  };

  const { app } = createApp({
    config,
    dbPool: { execute: async () => [[], []] },
    authRepository: repos.authRepository,
    userFeaturesRepository: repos.userFeaturesRepository,
    verifyGoogleIdToken,
    checkHealth: async () => true,
  });

  return { app, config, repos };
}

test('GET /health returns 200 when database is healthy and 503 when unhealthy', async () => {
  const { app } = buildTestHarness();
  const okRes = await request(app).get('/health');
  assert.equal(okRes.status, 200);
  assert.equal(okRes.body.status, 'ok');
  assert.equal(okRes.body.database, 'connected');

  const repos = createInMemoryRepositories();
  const { app: degradedApp } = createApp({
    config: {
      nodeEnv: 'test',
      port: 0,
      googleWebClientId: 'cid',
      jwtSecret: 'test-only-super-secret-key-min-32-chars!!',
      jwtExpiresIn: '7d',
      corsOrigin: '*',
      db: { host: 'localhost', port: 3306, user: 'root', password: '', database: 'test' },
    },
    dbPool: {},
    authRepository: repos.authRepository,
    userFeaturesRepository: repos.userFeaturesRepository,
    checkHealth: async () => false,
  });
  const degradedRes = await request(degradedApp).get('/health');
  assert.equal(degradedRes.status, 503);
  assert.equal(degradedRes.body.status, 'degraded');

  const { app: errorApp } = createApp({
    config: {
      nodeEnv: 'test',
      port: 0,
      googleWebClientId: 'cid',
      jwtSecret: 'test-only-super-secret-key-min-32-chars!!',
      jwtExpiresIn: '7d',
      corsOrigin: '*',
      db: { host: 'localhost', port: 3306, user: 'root', password: '', database: 'test' },
    },
    dbPool: {},
    authRepository: repos.authRepository,
    userFeaturesRepository: repos.userFeaturesRepository,
    checkHealth: async () => {
      throw new Error('Connection refused');
    },
  });
  const errRes = await request(errorApp).get('/health');
  assert.equal(errRes.status, 503);
  assert.equal(errRes.body.status, 'error');
});

test('POST /auth/google validates input, rejects bad token, creates user and updates last_login_at', async () => {
  const { app, repos } = buildTestHarness();

  const missingTokenRes = await request(app).post('/auth/google').send({});
  assert.equal(missingTokenRes.status, 400);

  const badTokenRes = await request(app)
    .post('/auth/google')
    .send({ idToken: 'tampered-or-wrong-audience-token' });
  assert.equal(badTokenRes.status, 401);

  const firstLogin = await request(app)
    .post('/auth/google')
    .send({ idToken: 'valid-google-token-user-a' });
  assert.equal(firstLogin.status, 200);
  assert.ok(firstLogin.body.token);
  assert.equal(firstLogin.body.user.email, 'alice@example.com');
  assert.equal(firstLogin.body.user.name, 'Alice Reader');
  const firstLoginAt = repos.users[0].last_login_at;

  const secondLogin = await request(app)
    .post('/auth/google')
    .send({ idToken: 'valid-google-token-user-a' });
  assert.equal(secondLogin.status, 200);
  assert.equal(repos.users.length, 1);
  assert.equal(secondLogin.body.user.id, firstLogin.body.user.id);
  assert.notEqual(repos.users[0].last_login_at, firstLoginAt);
});

test('Google verifier enforces audience matching GOOGLE_WEB_CLIENT_ID', async () => {
  const verifier = createGoogleTokenVerifier('expected-client-id.apps.googleusercontent.com');
  await assert.rejects(
    () => verifier('invalid.jwt.token'),
    (err) => err && err.statusCode === 401
  );

  const unconfiguredVerifier = createGoogleTokenVerifier('your-google-web-client-id.apps.googleusercontent.com');
  await assert.rejects(
    () => unconfiguredVerifier('anything'),
    (err) => err && err.statusCode === 500
  );
});

test('Protected endpoints reject missing, invalid, and expired JWTs, and logout invalidates token', async () => {
  const { app, config } = buildTestHarness();

  // Guest gets 401 on protected routes
  assert.equal((await request(app).get('/auth/me')).status, 401);
  assert.equal((await request(app).post('/news/42/save')).status, 401);
  assert.equal((await request(app).delete('/news/42/save')).status, 401);
  assert.equal((await request(app).get('/me/saved')).status, 401);
  assert.equal(
    (await request(app).post('/news/42/comments').send({ comment_text: 'hi' })).status,
    401
  );
  assert.equal((await request(app).get('/me/comments')).status, 401);
  assert.equal((await request(app).post('/news/42/view')).status, 401);
  assert.equal((await request(app).get('/me/history')).status, 401);

  // Malformed and wrong-secret tokens rejected with 401
  assert.equal(
    (await request(app).get('/auth/me').set('Authorization', 'Bearer not-a-jwt')).status,
    401
  );
  const wrongSecretToken = jwt.sign(
    { sub: '1', jti: crypto.randomUUID() },
    'wrong-secret-key-not-matching-server',
    { expiresIn: '1h', issuer: 'ntoday-auth', audience: 'ntoday-mobile' }
  );
  assert.equal(
    (await request(app).get('/auth/me').set('Authorization', `Bearer ${wrongSecretToken}`)).status,
    401
  );

  // Expired token rejected with 401
  const expiredToken = jwt.sign(
    { sub: '1', jti: crypto.randomUUID() },
    config.jwtSecret,
    { expiresIn: -10, issuer: 'ntoday-auth', audience: 'ntoday-mobile' }
  );
  assert.equal(
    (await request(app).get('/auth/me').set('Authorization', `Bearer ${expiredToken}`)).status,
    401
  );

  // Login -> /auth/me works -> /auth/logout -> /auth/me returns 401
  const loginRes = await request(app)
    .post('/auth/google')
    .send({ idToken: 'valid-google-token-user-a' });
  const token = loginRes.body.token;

  const meRes = await request(app).get('/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.user.email, 'alice@example.com');

  const logoutRes = await request(app)
    .post('/auth/logout')
    .set('Authorization', `Bearer ${token}`);
  assert.equal(logoutRes.status, 200);
  assert.equal(logoutRes.body.success, true);

  const afterLogoutMe = await request(app)
    .get('/auth/me')
    .set('Authorization', `Bearer ${token}`);
  assert.equal(afterLogoutMe.status, 401);
});

test('Guest can read public comments while saved, comments, and history remain strictly isolated per user', async () => {
  const { app } = buildTestHarness();

  // Login Alice & Bob
  const aliceRes = await request(app)
    .post('/auth/google')
    .send({ idToken: 'valid-google-token-user-a' });
  const bobRes = await request(app)
    .post('/auth/google')
    .send({ idToken: 'valid-google-token-user-b' });

  const aliceToken = aliceRes.body.token;
  const bobToken = bobRes.body.token;

  // Alice saves news 101 (first time 201, duplicate 200)
  const saveAlice1 = await request(app)
    .post('/news/101/save')
    .set('Authorization', `Bearer ${aliceToken}`);
  assert.equal(saveAlice1.status, 201);
  const saveAliceDup = await request(app)
    .post('/news/101/save')
    .set('Authorization', `Bearer ${aliceToken}`);
  assert.equal(saveAliceDup.status, 200);

  // Bob saves news 202
  const saveBob = await request(app)
    .post('/news/202/save')
    .set('Authorization', `Bearer ${bobToken}`);
  assert.equal(saveBob.status, 201);

  // Alice and Bob post comments on 101; blank comment gets 400
  assert.equal(
    (
      await request(app)
        .post('/news/101/comments')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ comment_text: '   ' })
    ).status,
    400
  );
  const cAlice = await request(app)
    .post('/news/101/comments')
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ comment_text: 'Alice comment on 101' });
  assert.equal(cAlice.status, 201);

  const cBob = await request(app)
    .post('/news/101/comments')
    .set('Authorization', `Bearer ${bobToken}`)
    .send({ comment_text: 'Bob comment on 101' });
  assert.equal(cBob.status, 201);

  // Alice and Bob record distinct viewed history
  assert.equal(
    (await request(app).post('/news/301/view').set('Authorization', `Bearer ${aliceToken}`)).status,
    201
  );
  assert.equal(
    (await request(app).post('/news/401/view').set('Authorization', `Bearer ${bobToken}`)).status,
    201
  );

  // Public GET /news/101/comments works for unauthenticated guest and includes both comments
  const guestComments = await request(app).get('/news/101/comments');
  assert.equal(guestComments.status, 200);
  assert.equal(guestComments.body.comments.length, 2);

  // Saved isolation
  const aliceSaved = await request(app).get('/me/saved').set('Authorization', `Bearer ${aliceToken}`);
  const bobSaved = await request(app).get('/me/saved').set('Authorization', `Bearer ${bobToken}`);
  assert.deepEqual(
    aliceSaved.body.items.map((i) => i.news_id),
    ['101']
  );
  assert.deepEqual(
    bobSaved.body.items.map((i) => i.news_id),
    ['202']
  );

  // Comments isolation
  const aliceComments = await request(app)
    .get('/me/comments')
    .set('Authorization', `Bearer ${aliceToken}`);
  const bobComments = await request(app)
    .get('/me/comments')
    .set('Authorization', `Bearer ${bobToken}`);
  assert.deepEqual(
    aliceComments.body.items.map((i) => i.comment_text),
    ['Alice comment on 101']
  );
  assert.deepEqual(
    bobComments.body.items.map((i) => i.comment_text),
    ['Bob comment on 101']
  );

  // History isolation
  const aliceHistory = await request(app)
    .get('/me/history')
    .set('Authorization', `Bearer ${aliceToken}`);
  const bobHistory = await request(app)
    .get('/me/history')
    .set('Authorization', `Bearer ${bobToken}`);
  assert.deepEqual(
    aliceHistory.body.items.map((i) => i.news_id),
    ['301']
  );
  assert.deepEqual(
    bobHistory.body.items.map((i) => i.news_id),
    ['401']
  );

  // Bob cannot delete Alice's saved item 101
  const bobDeleteAliceItem = await request(app)
    .delete('/news/101/save')
    .set('Authorization', `Bearer ${bobToken}`);
  assert.equal(bobDeleteAliceItem.status, 404);

  // Alice can delete her own saved item, second delete returns 404
  const aliceDelete = await request(app)
    .delete('/news/101/save')
    .set('Authorization', `Bearer ${aliceToken}`);
  assert.equal(aliceDelete.status, 200);
  assert.equal(aliceDelete.body.saved, false);

  const aliceDeleteAgain = await request(app)
    .delete('/news/101/save')
    .set('Authorization', `Bearer ${aliceToken}`);
  assert.equal(aliceDeleteAgain.status, 404);
});

test('getNewsDetailsByIds placeholder deduplicates ids without querying a news table', async () => {
  const details = await getNewsDetailsByIds(['10', '20', '10', '']);
  assert.deepEqual(details, [{ news_id: '10' }, { news_id: '20' }]);
});

test('Token service revokes JTI on logout', () => {
  const tokenService = createTokenService({
    jwtSecret: 'test-only-super-secret-key-min-32-chars!!',
    jwtExpiresIn: '1h',
  });
  const { token } = tokenService.signAccessToken({
    id: 7,
    email: 'reader@example.com',
    name: 'Reader',
  });
  const decoded = tokenService.verifyAccessToken(token);
  assert.equal(decoded.sub, '7');
  tokenService.revokeToken(decoded);
  assert.throws(() => tokenService.verifyAccessToken(token), /logged out/i);
});

test('schema.sql creates required user tables with utf8mb4 and no FK to news table', () => {
  const schemaPath = path.join(__dirname, '..', 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');

  assert.match(sql, /CREATE TABLE IF NOT EXISTS users/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS saved_news/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS comments/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS viewed_news/i);
  assert.match(sql, /utf8mb4/i);
  assert.match(sql, /ON DELETE CASCADE/i);
  assert.match(sql, /UNIQUE KEY.*\(user_id,\s*news_id\)/i);
  assert.doesNotMatch(sql, /CREATE TABLE IF NOT EXISTS\s+`?news`?/i);
  assert.doesNotMatch(sql, /REFERENCES\s+`?news`?/i);
});

test('Repositories always execute parameterized SQL queries (no raw input interpolation)', async () => {
  const executedCalls = [];
  const spyPool = {
    async execute(sql, params) {
      executedCalls.push({ sql, params });
      if (sql.includes('INSERT INTO')) {
        return [{ insertId: 99, affectedRows: 1 }, []];
      }
      if (sql.includes('FROM users WHERE')) {
        return [
          [
            {
              id: 99,
              google_id: 'g-1',
              email: 'test@example.com',
              name: 'Test',
              photo_url: null,
              created_at: new Date(),
              last_login_at: new Date(),
            },
          ],
          [],
        ];
      }
      if (sql.includes('FROM comments c')) {
        return [
          [
            {
              id: 5,
              user_id: 99,
              news_id: '42',
              comment_text: 'Safe comment',
              user_name: 'Test',
              user_photo_url: null,
              created_at: new Date(),
              updated_at: new Date(),
            },
          ],
          [],
        ];
      }
      return [[{ affectedRows: 1 }], []];
    },
  };

  const authRepo = createAuthRepository(spyPool);
  const featRepo = createUserFeaturesRepository(spyPool);

  const injectionPayload = "42'; DROP TABLE users; --";
  await authRepo.findOrCreateGoogleUser({
    googleId: 'g-1',
    email: 'test@example.com',
    name: "Robert'); DROP TABLE users;--",
    photoUrl: null,
  });
  await featRepo.saveNews(99, injectionPayload);
  await featRepo.addComment(99, injectionPayload, "hello' OR '1'='1");
  await featRepo.recordNewsView(99, injectionPayload);

  assert.ok(executedCalls.length >= 4);
  for (const call of executedCalls) {
    assert.ok(call.sql.includes('?'), `Expected SQL placeholders in: ${call.sql}`);
    assert.equal(call.sql.includes('DROP TABLE'), false);
    assert.ok(Array.isArray(call.params));
  }
});

test('Full mobile HTTP session lifecycle: guest read -> login -> auto-login /auth/me -> logout', async () => {
  const { app } = buildTestHarness();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Guest can read public comments without logging in
    const publicRes = await fetch(`${baseUrl}/news/55/comments`);
    assert.equal(publicRes.status, 200);
    const publicJson = await publicRes.json();
    assert.deepEqual(publicJson.comments, []);

    // 2. Guest trying to save gets 401
    const unauthSave = await fetch(`${baseUrl}/news/55/save`, { method: 'POST' });
    assert.equal(unauthSave.status, 401);

    // 3. Google login returns JWT, then pending Save action succeeds
    const loginRes = await fetch(`${baseUrl}/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'valid-google-token-user-a' }),
    });
    assert.equal(loginRes.status, 200);
    const { token, user } = await loginRes.json();
    assert.ok(token);
    assert.equal(user.email, 'alice@example.com');

    const authedSave = await fetch(`${baseUrl}/news/55/save`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(authedSave.status, 201);

    // 4. Simulated app restart: stored JWT restores user session via GET /auth/me & GET /me/saved
    const restartMe = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(restartMe.status, 200);
    const meJson = await restartMe.json();
    assert.equal(meJson.user.id, user.id);

    const restartSaved = await fetch(`${baseUrl}/me/saved`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(restartSaved.status, 200);
    const savedJson = await restartSaved.json();
    assert.deepEqual(
      savedJson.items.map((item) => item.news_id),
      ['55']
    );

    // 5. Logout revokes JWT; subsequent calls fail with 401 (triggering logout in client)
    const logoutRes = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(logoutRes.status, 200);

    const expiredOrLoggedOut = await fetch(`${baseUrl}/me/saved`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(expiredOrLoggedOut.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
