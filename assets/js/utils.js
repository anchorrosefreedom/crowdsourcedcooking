// Shared recipe helpers: data normalisation, tags, time, the paste-box parser.

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Only allow http(s) / Firebase Storage / data:image URLs into src/href attributes.
export function safeUrl(u) {
  const s = String(u ?? '').trim();
  if (/^https?:\/\//i.test(s) || /^data:image\//i.test(s)) return s;
  return '';
}

const BULLET = /^\s*(?:step\s*\d+\s*[:.)-]?|\d+[.)](?!\d)|[-*•–·▢□]|\(\d+\))\s*/i;

// Ingredients and steps are stored either as an array or as one string. Accept both.
export function toList(value, { steps = false } = {}) {
  let items = [];
  if (Array.isArray(value)) items = value.map(v => (typeof v === 'object' && v ? (v.text || v.name || '') : String(v ?? '')));
  else if (typeof value === 'string') items = value.split(/\r?\n/);
  else if (value && typeof value === 'object') items = Object.values(value).map(String);
  items = items.flatMap(line => {
    // "1. Do this 2. Do that" all on one line -> separate steps
    if (steps && /\b\d+[.)]\s+\S/.test(line) && (line.match(/(?:^|\s)\d+[.)]\s+/g) || []).length > 1) {
      return line.split(/\s(?=\d+[.)]\s+)/);
    }
    return [line];
  });
  return items.map(s => s.replace(BULLET, '').trim()).filter(Boolean);
}

// ---- Tags --------------------------------------------------------------
const TAG_ALIASES = {
  'mangoe': 'mango', 'mangoes': 'mango', 'breakfasts': 'breakfast', 'desserts': 'dessert',
  'main dishes': 'main dish', 'main-dishes': 'main dish', 'mains': 'main dish', 'side dishes': 'side dish',
  'sides': 'side dish', 'breads': 'bread', 'lemons': 'lemon', 'limes': 'lime', 'eggs': 'eggs', 'egg': 'eggs',
  'low-carb': 'low carb', 'lowcarb': 'low carb', 'gluten-free': 'gluten free', 'glutenfree': 'gluten free',
  'snacks': 'snack', 'soups': 'soup', 'salads': 'salad', 'drinks': 'drink', 'sauces': 'sauce'
};
const HIDDEN_TAGS = new Set(['test', '']);

export function tagKey(t) {
  let k = String(t ?? '').toLowerCase().replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return TAG_ALIASES[k] || k;
}
export function tagLabel(key) {
  const small = new Set(['and', 'or', 'of', 'with']);
  return key.split(' ').map((w, i) => (i && small.has(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
// All tags for a recipe: tags + category + ingredient tags, split on commas, normalised, de-duplicated.
export function recipeTags(r) {
  const raw = [].concat(r.tags || [], r.category ? [r.category] : [], r.ingredientTags || []);
  const out = new Map();
  for (const t of raw) for (const part of String(t).split(/[,;/]/)) {
    const k = tagKey(part);
    if (!HIDDEN_TAGS.has(k) && !out.has(k)) out.set(k, tagLabel(k));
  }
  return [...out].map(([key, label]) => ({ key, label }));
}
export function cleanTagsForSave(list) {
  return [...new Set(list.flatMap(t => String(t).split(/[,;]/)).map(tagKey).filter(k => k && !HIDDEN_TAGS.has(k)))].map(tagLabel);
}

// ---- Time / servings -------------------------------------------------------
export function parseMinutes(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return v;
  const s = String(v).toLowerCase();
  let m = 0, found = false;
  const h = s.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/); if (h) { m += parseFloat(h[1]) * 60; found = true; }
  const mi = s.match(/(\d+)\s*(?:m|min|mins|minute|minutes)\b/); if (mi) { m += parseInt(mi[1]); found = true; }
  if (!found) { const n = parseInt(s); if (!isNaN(n)) m = n; }
  return Math.round(m);
}
export function recipeMinutes(r) {
  const prep = parseMinutes(r.prepTime), cook = parseMinutes(r.cookTime);
  const total = parseMinutes(r.totalTime) || (prep + cook) || parseMinutes(r.time);
  return { prep, cook, total };
}
export function fmtMinutes(m) {
  if (!m) return '';
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), r = m % 60;
  return h + ' hr' + (r ? ' ' + r + ' min' : '');
}
export function servingsOf(r) {
  const s = parseInt(r.servings);
  return s > 0 ? s : null;
}

// ---- Display helpers -------------------------------------------------------
export function authorOf(r) {
  const a = [r.authorName, r.author].find(x => typeof x === 'string' && x.trim() && x !== '[object Object]' && x.toLowerCase() !== 'unknown');
  if (a) return a.trim();
  try { if (r.sourceUrl || r.recipeSourceLink) return new URL(r.sourceUrl || r.recipeSourceLink).hostname.replace(/^www\./, ''); } catch {}
  return 'A home cook';
}
export function imageOf(r) {
  return safeUrl(r.imageUrl) || safeUrl(r.image) || '';
}
const EMOJI = { chicken: '🍗', beef: '🥩', pork: '🥓', fish: '🐟', eggs: '🍳', breakfast: '🍳', dessert: '🍰', bread: '🍞', keto: '🥑', 'ice cream': '🍨', 'main dish': '🍲', 'side dish': '🥗' };
export function emojiOf(r) {
  for (const { key } of recipeTags(r)) if (EMOJI[key]) return EMOJI[key];
  return '🍽️';
}
// Obvious developer test entries and private MiMO copies are hidden from public lists (data is untouched).
export function isPublic(r) {
  if (r.isMimo === true) return false;
  const title = String(r.title || '').trim();
  if (!title) return false;
  if (/\btest\b/i.test(title)) return false;
  if (/^(test|browser)$/i.test(String(r.author || '').trim())) return false;
  return true;
}
export function createdMs(r) {
  const c = r.createdAt;
  if (!c) return 0;
  if (typeof c.toMillis === 'function') return c.toMillis();
  if (c.seconds) return c.seconds * 1000;
  const t = Date.parse(c); return isNaN(t) ? 0 : t;
}
export function searchText(r) {
  return [r.title, r.description, authorOf(r), ...toList(r.ingredients), ...recipeTags(r).map(t => t.label)].join(' ').toLowerCase();
}

export function recipeCard(r) {
  const img = imageOf(r);
  const { total } = recipeMinutes(r);
  const tags = recipeTags(r).slice(0, 3).map(t => '<span class="chip chip-sm">' + esc(t.label) + '</span>').join('');
  return '<a class="card" href="recipe.html?id=' + encodeURIComponent(r.id) + '">' +
    '<div class="card-img">' + (img ? '<img loading="lazy" src="' + esc(img) + '" alt="" onerror="this.outerHTML=\'<span class=card-emoji>' + emojiOf(r) + '</span>\'">' : '<span class="card-emoji">' + emojiOf(r) + '</span>') + '</div>' +
    '<div class="card-body"><h3>' + esc(r.title) + '</h3>' +
    '<p class="card-meta">' + esc(authorOf(r)) + (total ? ' · ⏱ ' + fmtMinutes(total) : '') + ((r.upvotes | 0) > 0 ? ' · 👍 ' + (r.upvotes | 0) : '') + '</p>' +
    (tags ? '<div class="chips">' + tags + '</div>' : '') + '</div></a>';
}

// Only allow redirects back to a page on this site (prevents open redirects and loops).
export function safeRedirect(target, fallback = 'index.html') {
  const t = String(target || '');
  if (!t || /^[a-z]+:|^\/\/|\\/i.test(t) || /login\.html|logout\.html/i.test(t)) return fallback;
  return t.replace(/^\/+/, '');
}

// ---- Paste box: split free text into a recipe ------------------------------
const ING_HEAD = /^\s*(ingredients?|what you(?:'|’)ll need|you will need)\s*:?\s*$/i;
const STEP_HEAD = /^\s*(instructions?|directions?|method|steps|preparation|how to make(?: it)?)\s*:?\s*$/i;
const NOTE_HEAD = /^\s*(notes?|tips?|nutrition(?: facts| info)?)\s*:?\s*$/i;
const SERVES = /^\s*(?:serves|servings?|yield|makes)\s*:?\s*(\d+)/i;
const PREP = /^\s*prep(?:aration)?\s*time\s*:?\s*(.+)$/i;
const COOK = /^\s*cook(?:ing)?\s*time\s*:?\s*(.+)$/i;
const TOTAL = /^\s*total\s*time\s*:?\s*(.+)$/i;
const QTY = /^\s*(?:[-*•▢]\s*)?(?:\d|[½⅓⅔¼¾⅛]|a\s+(?:pinch|dash|handful)|one\b|two\b|half\b|pinch\b|salt\b)/i;
const UNIT = /\b(cups?|tbsp|tablespoons?|tsp|teaspoons?|oz|ounces?|lbs?|pounds?|grams?|g|kg|ml|l|cloves?|pinch|dash|cans?|sticks?|slices?)\b/i;

export function parseRecipeText(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim());
  const out = { title: '', description: '', ingredients: [], steps: [], notes: [], servings: '', prepTime: '', cookTime: '', totalTime: '' };
  let section = 'head';
  const head = [];
  for (const raw of lines) {
    if (!raw) continue;
    let line = raw.replace(/^title\s*:\s*/i, '');
    let m;
    if (ING_HEAD.test(line)) { section = 'ing'; continue; }
    if (STEP_HEAD.test(line)) { section = 'step'; continue; }
    if (NOTE_HEAD.test(line)) { section = 'note'; continue; }
    if ((m = line.match(SERVES))) { out.servings = m[1]; continue; }
    if ((m = line.match(PREP))) { out.prepTime = String(parseMinutes(m[1]) || ''); continue; }
    if ((m = line.match(COOK))) { out.cookTime = String(parseMinutes(m[1]) || ''); continue; }
    if ((m = line.match(TOTAL))) { out.totalTime = String(parseMinutes(m[1]) || ''); continue; }
    // "Ingredients: 2 eggs, 1 cup milk" on one line
    if ((m = line.match(/^ingredients?\s*:\s*(.+)$/i))) { section = 'ing'; line = m[1]; if (!/\n/.test(line) && line.includes(',')) { out.ingredients.push(...line.split(',').map(s => s.trim()).filter(Boolean)); continue; } }
    if ((m = line.match(/^(?:instructions?|directions?|method|steps)\s*:\s*(.+)$/i))) { section = 'step'; line = m[1]; }
    if (section === 'head') head.push(line);
    else if (section === 'ing') out.ingredients.push(line);
    else if (section === 'step') out.steps.push(line);
    else out.notes.push(line);
  }
  if (head.length) out.title = head.shift();
  if (!out.ingredients.length && !out.steps.length) {
    // No headings: guess line by line. Short lines with quantities -> ingredients, sentences -> steps.
    for (const l of head) {
      if ((QTY.test(l) || UNIT.test(l)) && l.length < 80 && !/[.!]\s*\S.*[.!]$/.test(l)) out.ingredients.push(l);
      else if (l.length > 40 || /^\s*\d+[.)]\s/.test(l)) out.steps.push(l);
      else if (!out.description && !out.ingredients.length) out.description = l;
      else out.ingredients.push(l);
    }
  } else {
    out.description = head.join(' ');
  }
  out.ingredients = toList(out.ingredients);
  out.steps = toList(out.steps, { steps: true });
  out.title = out.title.replace(/\s+-\s+.*(mom|blog|kitchen|\.com).*$/i, '').trim();
  return out;
}
