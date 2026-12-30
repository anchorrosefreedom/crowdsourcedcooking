'use strict';

const CATEGORIES = [
  'Main Dishes',
  'Meats',
  'Side Dishes',
  'Breakfasts',
  'Appetizers & Snacks',
  'Soups & Stews',
  'Salads',
  'Breads',
  'Sauces & Condiments',
  'Spice Mix',
  'Desserts',
  'Drinks',
  'Other',
];

const CATEGORY_SET = new Set(CATEGORIES);

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const EXACT_ALLOWED_ORIGINS = new Set([
  'https://crowdsourcedcooking.com',
  'https://www.crowdsourcedcooking.com',
  'https://crowdsourcedcooking.web.app',
  'https://crowdsourcedcooking.firebaseapp.com',
]);

const PREVIEW_ORIGIN_RE = /^https:\/\/crowdsourcedcooking--[a-z0-9-]+\.(?:web\.app|firebaseapp\.com)$/i;

const USER_DAILY_LIMIT = 15;
const GLOBAL_DAILY_LIMIT = 200;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB decoded
const MAX_BASE64_CHARS = 4_200_000;
const GROK_API_URL = 'https://api.grok.com/v1/responses';
const DEFAULT_MODEL = 'grok-4.3';
const MAX_OUTPUT_TOKENS = 2048;
const QUOTA_COLLECTION = 'recipe_scan_quotas';

const RECIPE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'found',
    'reason',
    'title',
    'description',
    'servings',
    'prepMinutes',
    'cookMinutes',
    'ingredients',
    'steps',
    'categories',
  ],
  properties: {
    found: { type: 'boolean' },
    reason: { type: 'string' },
    title: { type: 'string' },
    description: { type: 'string' },
    servings: { type: ['integer', 'null'] },
    prepMinutes: { type: ['integer', 'null'] },
    cookMinutes: { type: ['integer', 'null'] },
    ingredients: { type: 'array', items: { type: 'string' } },
    steps: { type: 'array', items: { type: 'string' } },
    categories: {
      type: 'array',
      items: { type: 'string', enum: CATEGORIES },
    },
  },
};

const SYSTEM_PROMPT = [
  'You are a careful recipe transcriber for a home-cooking cookbook app.',
  'Read the recipe shown in the photo (typed, printed, or handwritten) and transcribe it faithfully into the JSON schema.',
  'Rules:',
  '- Transcribe only what is actually in the photo. Never invent ingredients, quantities, times, servings, or steps that are not visible.',
  '- If description, servings, prepMinutes, or cookMinutes are not shown in the photo, return "" for strings or null for numbers.',
  '- Put one ingredient per item in ingredients, keeping exact fractions and units as written.',
  '- Put one step per item in steps, in order, without leading step numbers like "1." or "2.".',
  '- Optionally suggest 1 to 3 matching categories from the allowed enum list; if unsure, return [].',
  '- If the image does not contain a readable recipe (for example, a non-recipe photo, blank page, or illegible blur), set found=false, write a brief friendly reason, and return empty strings/arrays and nulls for recipe fields.',
].join('\n');

function isAllowedOrigin(origin) {
  if (!origin || typeof origin !== 'string') return false;
  return EXACT_ALLOWED_ORIGINS.has(origin) || PREVIEW_ORIGIN_RE.test(origin);
}

function applyCors(req, res) {
  const origin = req.headers?.origin || req.get?.('origin') || '';
  if (origin && isAllowedOrigin(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.set('Access-Control-Max-Age', '3600');
    return true;
  }
  return false;
}

function detectMimeFromBytes(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function validateImagePayload(body) {
  if (!body || typeof body !== 'object') {
    return { error: 'Please choose a recipe photo to scan.' };
  }
  let rawBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  let declaredMime = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';

  const dataUrlMatch = rawBase64.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
  if (dataUrlMatch) {
    if (!declaredMime) declaredMime = dataUrlMatch[1].toLowerCase();
    rawBase64 = dataUrlMatch[2];
  }

  if (!rawBase64) {
    return { error: 'Please choose a recipe photo to scan.' };
  }
  if (rawBase64.length > MAX_BASE64_CHARS) {
    return { error: 'That photo is too large to scan. Please try a smaller photo.' };
  }
  if (declaredMime && !ALLOWED_MIME_TYPES.has(declaredMime)) {
    return { error: 'Please upload a JPEG, PNG, or WebP photo.' };
  }

  // Strip whitespace and verify base64 characters.
  const cleaned = rawBase64.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+=*$/.test(cleaned)) {
    return { error: 'Could not read that photo. Please try taking or choosing it again.' };
  }

  const buf = Buffer.from(cleaned, 'base64');
  if (buf.length === 0) {
    return { error: 'Could not read that photo. Please try taking or choosing it again.' };
  }
  if (buf.length > MAX_IMAGE_BYTES) {
    return { error: 'That photo is too large to scan. Please try a smaller photo.' };
  }

  const detectedMime = detectMimeFromBytes(buf);
  if (!detectedMime || !ALLOWED_MIME_TYPES.has(detectedMime)) {
    return { error: 'Please upload a JPEG, PNG, or WebP photo.' };
  }

  return {
    mimeType: detectedMime,
    base64: buf.toString('base64'),
    bytes: buf.length,
  };
}

function utcDateKey(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

async function consumeDailyQuota(db, uid, options = {}) {
  const userLimit = options.userLimit ?? USER_DAILY_LIMIT;
  const globalLimit = options.globalLimit ?? GLOBAL_DAILY_LIMIT;
  const dateKey = utcDateKey(options.now || new Date());
  const globalRef = db.collection(QUOTA_COLLECTION).doc(`global_${dateKey}`);
  const userRef = db.collection(QUOTA_COLLECTION).doc(`user_${uid}_${dateKey}`);

  return db.runTransaction(async (tx) => {
    const [globalSnap, userSnap] = await Promise.all([tx.get(globalRef), tx.get(userRef)]);
    const globalCount = globalSnap.exists ? Number(globalSnap.data()?.count || 0) : 0;
    const userCount = userSnap.exists ? Number(userSnap.data()?.count || 0) : 0;

    if (globalCount >= globalLimit) {
      return {
        allowed: false,
        reason: 'global_limit',
        message: 'The site has reached its daily recipe scan limit. Please try again tomorrow, or paste or type your recipe.',
      };
    }
    if (userCount >= userLimit) {
      return {
        allowed: false,
        reason: 'user_limit',
        message: `You have reached your daily limit of ${userLimit} recipe scans. Please try again tomorrow, or paste or type your recipe.`,
      };
    }

    const updatedAt = options.timestamp ? options.timestamp() : new Date().toISOString();
    tx.set(globalRef, { date: dateKey, count: globalCount + 1, updatedAt }, { merge: true });
    tx.set(userRef, { uid, date: dateKey, count: userCount + 1, updatedAt }, { merge: true });

    return {
      allowed: true,
      userUsed: userCount + 1,
      userRemaining: userLimit - (userCount + 1),
      globalUsed: globalCount + 1,
    };
  });
}

function extractResponseText(payload) {
  if (typeof payload?.output_text === 'string' && payload.output_text.trim()) {
    return payload.output_text;
  }
  const output = Array.isArray(payload?.output) ? payload.output : [];
  for (const item of output) {
    if (item?.type === 'message' && Array.isArray(item.content)) {
      for (const part of item.content) {
        if ((part?.type === 'output_text' || part?.type === 'text') && typeof part.text === 'string' && part.text.trim()) {
          return part.text;
        }
      }
    }
  }
  return '';
}

function cleanInt(v, min, max) {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function sanitizeRecipeResult(raw) {
  if (!raw || typeof raw !== 'object') {
    return { found: false, reason: 'No recipe could be read from that photo.' };
  }
  const ingredients = Array.isArray(raw.ingredients)
    ? raw.ingredients.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 100)
    : [];
  const steps = Array.isArray(raw.steps)
    ? raw.steps.map((s) => String(s || '').trim().replace(/^\d+[.)]\s+/, '')).filter(Boolean).slice(0, 100)
    : [];
  const title = String(raw.title || '').trim().slice(0, 140);
  const description = String(raw.description || '').trim().slice(0, 600);
  const categories = Array.isArray(raw.categories)
    ? [...new Set(raw.categories.map((c) => String(c || '').trim()).filter((c) => CATEGORY_SET.has(c)))].slice(0, 4)
    : [];

  if (!raw.found || (!title && ingredients.length === 0 && steps.length === 0)) {
    return {
      found: false,
      reason: String(raw.reason || '').trim().slice(0, 240) || 'No recipe was found in that photo. Try a clearer, well-lit photo of the recipe.',
    };
  }

  return {
    found: true,
    recipe: {
      title,
      description,
      servings: cleanInt(raw.servings, 1, 100),
      prepTime: cleanInt(raw.prepMinutes, 0, 2000),
      cookTime: cleanInt(raw.cookMinutes, 0, 2000),
      ingredients,
      steps,
      categories,
    },
  };
}

async function callGrokScanner({ apiKey, mimeType, base64, model = DEFAULT_MODEL, fetchImpl = fetch }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 50_000);
  try {
    const res = await fetchImpl(GROK_API_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        store: false,
        max_output_tokens: MAX_OUTPUT_TOKENS,
        instructions: SYSTEM_PROMPT,
        input: [
          {
            role: 'user',
            content: [
              {
                type: 'input_image',
                image_url: `data:${mimeType};base64,${base64}`,
                detail: 'high',
              },
              {
                type: 'input_text',
                text: 'Transcribe the recipe in this photo into the requested JSON schema.',
              },
            ],
          },
        ],
        text: {
          format: {
            type: 'json_schema',
            name: 'recipe_scan',
            strict: true,
            schema: RECIPE_SCHEMA,
          },
        },
      }),
    });

    if (!res.ok) {
      const err = new Error(`Grok API error (${res.status})`);
      err.status = res.status;
      throw err;
    }

    const payload = await res.json();
    const text = extractResponseText(payload);
    if (!text) {
      throw new Error('Empty model response');
    }
    const parsed = JSON.parse(text);
    return {
      result: sanitizeRecipeResult(parsed),
      usage: payload.usage || null,
      model: payload.model || model,
    };
  } finally {
    clearTimeout(timer);
  }
}

function createHandler({ verifyIdToken, consumeQuota, scanImage, getApiKey, logger = console }) {
  return async function handleScanRecipePhoto(req, res) {
    const origin = req.headers?.origin || req.get?.('origin') || '';
    const corsAllowed = applyCors(req, res);

    if (req.method === 'OPTIONS') {
      if (origin && !corsAllowed) {
        return res.status(403).json({ error: 'Origin not allowed.' });
      }
      return res.status(204).send('');
    }

    if (origin && !corsAllowed) {
      return res.status(403).json({ error: 'Origin not allowed.' });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed.' });
    }

    // Verify Firebase ID token.
    const authHeader = req.headers?.authorization || req.get?.('authorization') || '';
    const match = typeof authHeader === 'string' ? authHeader.match(/^Bearer\s+(.+)$/i) : null;
    if (!match || !match[1]) {
      return res.status(401).json({ error: 'Please sign in to scan a recipe photo.' });
    }

    let decoded;
    try {
      decoded = await verifyIdToken(match[1].trim());
    } catch {
      return res.status(401).json({ error: 'Your sign-in session expired. Please sign in again.' });
    }

    if (!decoded || !decoded.uid) {
      return res.status(401).json({ error: 'Please sign in to scan a recipe photo.' });
    }

    if (decoded.firebase?.sign_in_provider === 'anonymous') {
      return res.status(403).json({ error: 'Please sign in with an account to scan a recipe photo.' });
    }

    // Validate image payload before consuming quota.
    const validated = validateImagePayload(req.body);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }

    // Enforce per-user and site-wide daily caps atomically.
    let quota;
    try {
      quota = await consumeQuota(decoded.uid);
    } catch (err) {
      logger.error('Quota check failed:', err?.message || err);
      return res.status(503).json({ error: 'Recipe scanning is temporarily unavailable. Please try again shortly.' });
    }

    if (!quota.allowed) {
      return res.status(429).json({ error: quota.message });
    }

    const apiKey = getApiKey();
    if (!apiKey) {
      logger.error('XAI_API_KEY secret is missing');
      return res.status(503).json({ error: 'Recipe scanning is temporarily unavailable. Please try again later.' });
    }

    try {
      const { result } = await scanImage({
        apiKey,
        mimeType: validated.mimeType,
        base64: validated.base64,
      });

      if (!result.found) {
        return res.status(200).json({
          found: false,
          error: result.reason,
          remainingToday: quota.userRemaining,
        });
      }

      return res.status(200).json({
        found: true,
        recipe: result.recipe,
        remainingToday: quota.userRemaining,
      });
    } catch (err) {
      logger.error('Recipe scan failed:', err?.status || '', err?.message || err);
      if (err?.name === 'AbortError') {
        return res.status(504).json({ error: 'Scanning took too long. Please try again with a clearer or smaller photo.' });
      }
      return res.status(502).json({ error: 'Could not read that recipe right now. Please try again or paste/type the recipe.' });
    }
  };
}

module.exports = {
  CATEGORIES,
  USER_DAILY_LIMIT,
  GLOBAL_DAILY_LIMIT,
  MAX_IMAGE_BYTES,
  DEFAULT_MODEL,
  QUOTA_COLLECTION,
  RECIPE_SCHEMA,
  isAllowedOrigin,
  validateImagePayload,
  utcDateKey,
  consumeDailyQuota,
  sanitizeRecipeResult,
  callGrokScanner,
  createHandler,
};
