// Per-user profile (kept after the channel closes). The Torn key is stored AES-256-GCM encrypted.
const { own } = require('./db');
const { encrypt, decrypt } = require('./crypto');
const { DEFAULT_BUY, DEFAULT_SETTINGS } = require('./lib/scoreConfig');
const L = require('./limits');

const clone = (o) => JSON.parse(JSON.stringify(o));
const fresh = (discordId) => ({
  _id: discordId, tornId: null, tornName: null, keyEnc: null,
  searches: [],                                  // [{ id, scope: { kind: 'items', ids } | { kind: 'category', type } }]
  buy: clone(DEFAULT_BUY),
  settings: clone(DEFAULT_SETTINGS),             // same as the main bot's /score
  mute: false, createdAt: new Date(),
});

async function get(discordId) {
  const p = await own.profiles.findOne({ _id: discordId });
  if (!p) return null;
  // new criteria added later in the main bot's defaults appear automatically
  if (!Array.isArray(p.searches)) {              // old profiles had ONE scope
    const sc = p.scope;
    p.searches = sc && (sc.kind === 'items' || sc.kind === 'category') ? [{ id: 's1', scope: sc }] : [];
  }
  p.buy = { ...clone(DEFAULT_BUY), ...p.buy };
  p.settings = { ...clone(DEFAULT_SETTINGS), ...p.settings };
  return p;
}
const ensure = async (discordId) => (await get(discordId)) || (await own.profiles.insertOne(fresh(discordId)), fresh(discordId));
const patch = (discordId, set) => own.profiles.updateOne({ _id: discordId }, { $set: set });

async function setKey(discordId, tornId, name, key) {
  await ensure(discordId);
  await patch(discordId, { tornId, tornName: name, keyEnc: encrypt(key) });
}
const removeKey = (discordId) => patch(discordId, { keyEnc: null });
/** Decrypts only when needed; null if there is no key or it can't be decrypted. */
function keyOf(profile) {
  if (!profile || !profile.keyEnc) return null;
  try { return decrypt(profile.keyEnc); } catch { return null; }
}

/** Adds a search. { ok, search } or { error: 'limit' | 'dup' }. */
async function addSearch(discordId, scope) {
  const p = await get(discordId);
  if (p.searches.length >= L.MAX_SEARCHES) return { error: 'limit' };
  if (scope.kind === 'category' && p.searches.some((x) => x.scope.kind === 'category' && x.scope.type === scope.type)) return { error: 'dup' };
  const search = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), scope };
  await patch(discordId, { searches: [...p.searches, search] });
  return { ok: true, search };
}
async function removeSearch(discordId, id) {
  const p = await get(discordId);
  const searches = p.searches.filter((x) => x.id !== id);
  if (searches.length === p.searches.length) return false;
  await patch(discordId, { searches });
  return true;
}

/**
 * Splits the user's request budget (`budget` items per cycle = 10 per machine) between ALL active searches.
 * Round robin by rank: every search gets the same share, and what one search does not use goes to the others.
 * An item that is in two searches is scanned once (it costs one slot).
 * Returns { ids: [itemId...], per: [{ id, wanted, scanned }] }.
 */
function allocate(profile, cat, budget) {
  const cap = Math.max(0, Math.min(budget, L.MAX_ITEMS_PER_SEARCH));
  const lists = profile.searches.map((x) => {
    const sc = x.scope || {};
    const all = sc.kind === 'items' ? (sc.ids || []) : sc.kind === 'category' ? (cat.types.get(sc.type) || []) : [];
    return { id: x.id, list: all.slice(0, L.MAX_ITEMS_PER_SEARCH) };
  });
  const taken = new Set(), ids = [];
  for (let k = 0; ids.length < cap; k++) {
    let more = false;
    for (const l of lists) {
      if (l.list.length <= k) continue;
      more = true;
      const id = l.list[k];
      if (taken.has(id)) continue;
      if (ids.length >= cap) break;
      taken.add(id); ids.push(id);
    }
    if (!more) break;
  }
  const per = lists.map((l) => ({ id: l.id, wanted: l.list.length, scanned: l.list.filter((id) => taken.has(id)).length }));
  return { ids, per };
}

module.exports = { get, ensure, patch, setKey, removeKey, keyOf, addSearch, removeSearch, allocate, fresh, clone };
