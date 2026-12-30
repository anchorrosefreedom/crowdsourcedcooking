import test from 'node:test';
import assert from 'node:assert/strict';
import scanner from '../lib/scanner.js';

const {
  isAllowedOrigin,
  validateImagePayload,
  consumeDailyQuota,
  sanitizeRecipeResult,
  createHandler,
  USER_DAILY_LIMIT,
  GLOBAL_DAILY_LIMIT,
} = scanner;

// Minimal valid 1x1 JPEG header + bytes for payload validation tests
const TINY_JPEG_B64 = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
]).toString('base64');

function createMockRes() {
  const headers = {};
  const res = {
    statusCode: 200,
    body: null,
    headers,
    set(k, v) { headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
    send(data) { this.body = data; return this; },
  };
  return res;
}

function createFakeFirestore() {
  const docs = new Map();
  return {
    docs,
    collection(col) {
      return {
        doc(id) {
          return { key: `${col}/${id}` };
        },
      };
    },
    async runTransaction(fn) {
      const writes = [];
      const tx = {
        async get(ref) {
          const data = docs.get(ref.key);
          return { exists: data !== undefined, data: () => data };
        },
        set(ref, data, opts) {
          writes.push({ key: ref.key, data, opts });
        },
      };
      const result = await fn(tx);
      for (const w of writes) {
        const prev = w.opts?.merge ? (docs.get(w.key) || {}) : {};
        docs.set(w.key, { ...prev, ...w.data });
      }
      return result;
    },
  };
}

test('CORS allows production and preview origins and blocks others', () => {
  assert.equal(isAllowedOrigin('https://crowdsourcedcooking.com'), true);
  assert.equal(isAllowedOrigin('https://www.crowdsourcedcooking.com'), true);
  assert.equal(isAllowedOrigin('https://crowdsourcedcooking.web.app'), true);
  assert.equal(isAllowedOrigin('https://crowdsourcedcooking--preview-oegzhrxa.web.app'), true);
  assert.equal(isAllowedOrigin('https://evil.example.com'), false);
  assert.equal(isAllowedOrigin('https://crowdsourcedcooking.com.evil.com'), false);
});

test('validateImagePayload accepts valid JPEG and rejects invalid types/oversize', () => {
  const ok = validateImagePayload({ imageBase64: TINY_JPEG_B64, mimeType: 'image/jpeg' });
  assert.equal(ok.mimeType, 'image/jpeg');
  assert.ok(ok.bytes > 0);

  const badType = validateImagePayload({ imageBase64: Buffer.from('hello world 123456').toString('base64'), mimeType: 'image/jpeg' });
  assert.ok(badType.error);

  const badMime = validateImagePayload({ imageBase64: TINY_JPEG_B64, mimeType: 'image/gif' });
  assert.ok(badMime.error);
});

test('handler rejects unauthenticated, invalid token, and anonymous users', async () => {
  const handler = createHandler({
    verifyIdToken: async (token) => {
      if (token === 'anon') return { uid: 'u-anon', firebase: { sign_in_provider: 'anonymous' } };
      if (token === 'good') return { uid: 'u-1', firebase: { sign_in_provider: 'password' } };
      throw new Error('bad token');
    },
    consumeQuota: async () => ({ allowed: true, userRemaining: 14 }),
    scanImage: async () => ({ result: { found: true, recipe: { title: 'Test', ingredients: ['1 egg'], steps: ['Cook'], categories: [] } } }),
    getApiKey: () => 'fake-key',
    logger: { error() {} },
  });

  // Missing header
  let res = createMockRes();
  await handler({ method: 'POST', headers: { origin: 'https://crowdsourcedcooking.com' }, body: {} }, res);
  assert.equal(res.statusCode, 401);

  // Invalid token
  res = createMockRes();
  await handler({ method: 'POST', headers: { origin: 'https://crowdsourcedcooking.com', authorization: 'Bearer nope' }, body: {} }, res);
  assert.equal(res.statusCode, 401);

  // Anonymous user
  res = createMockRes();
  await handler({ method: 'POST', headers: { origin: 'https://crowdsourcedcooking.com', authorization: 'Bearer anon' }, body: {} }, res);
  assert.equal(res.statusCode, 403);

  // Disallowed origin
  res = createMockRes();
  await handler({ method: 'POST', headers: { origin: 'https://evil.example.com', authorization: 'Bearer good' }, body: {} }, res);
  assert.equal(res.statusCode, 403);

  // Valid signed-in user + valid image
  res = createMockRes();
  await handler(
    {
      method: 'POST',
      headers: { origin: 'https://crowdsourcedcooking.com', authorization: 'Bearer good' },
      body: { imageBase64: TINY_JPEG_B64, mimeType: 'image/jpeg' },
    },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.found, true);
  assert.equal(res.body.remainingToday, 14);
});

test('consumeDailyQuota enforces per-user cap of 15 and global cap of 200', async () => {
  const db = createFakeFirestore();
  const now = new Date('2026-12-29T18:00:00Z');

  for (let i = 1; i <= USER_DAILY_LIMIT; i++) {
    const q = await consumeDailyQuota(db, 'userA', { now });
    assert.equal(q.allowed, true);
    assert.equal(q.userUsed, i);
    assert.equal(q.userRemaining, USER_DAILY_LIMIT - i);
  }
  // 16th scan for userA is rejected
  const blockedUser = await consumeDailyQuota(db, 'userA', { now });
  assert.equal(blockedUser.allowed, false);
  assert.equal(blockedUser.reason, 'user_limit');

  // Another user still allowed until global cap (200)
  const userB = await consumeDailyQuota(db, 'userB', { now });
  assert.equal(userB.allowed, true);

  // Simulate global cap reached
  db.docs.set('recipe_scan_quotas/global_2026-12-29', { date: '2026-12-29', count: GLOBAL_DAILY_LIMIT });
  const blockedGlobal = await consumeDailyQuota(db, 'userC', { now });
  assert.equal(blockedGlobal.allowed, false);
  assert.equal(blockedGlobal.reason, 'global_limit');
});

test('sanitizeRecipeResult handles no-recipe and strips invalid categories', () => {
  const none = sanitizeRecipeResult({ found: false, reason: 'This is a photo of a dog.' });
  assert.equal(none.found, false);
  assert.match(none.reason, /dog/i);

  const ok = sanitizeRecipeResult({
    found: true,
    title: 'Garlic Pasta',
    description: 'Simple pasta.',
    servings: 4,
    prepMinutes: 5,
    cookMinutes: 15,
    ingredients: ['8 oz pasta', '2 cloves garlic'],
    steps: ['1. Boil pasta.', '2. Toss with garlic.'],
    categories: ['Main Dishes', 'Fake Category'],
  });
  assert.equal(ok.found, true);
  assert.deepEqual(ok.recipe.categories, ['Main Dishes']);
  assert.deepEqual(ok.recipe.steps, ['Boil pasta.', 'Toss with garlic.']);
});
