// Per-user profile (kept after the channel closes). The Torn key is stored AES-256-GCM encrypted.
const { own } = require('./db');
const { encrypt, decrypt } = require('./crypto');
const { DEFAULT_BUY, DEFAULT_SETTINGS } = require('./lib/scoreConfig');
const L = require('./limits');

const clone = (o) => JSON.parse(JSON.stringify(o));
const fresh = (discordId) => ({
  _id: discordId, tornId: null, tornName: null, keyEnc: null,
  scope: { kind: 'none' },                       // none | items {ids} | category {type}
  buy: clone(DEFAULT_BUY),
  settings: { ...clone(DEFAULT_SETTINGS), minShowScore: 50 }, // sensible threshold for a personal feed
  mute: false, createdAt: new Date(),
});

async function get(discordId) {
  const p = await own.profiles.findOne({ _id: discordId });
  if (!p) return null;
  // new criteria added later in the main bot's defaults appear automatically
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

/** Item ids to scan: chosen items, or the most valuable items of a category (capped). */
function itemIds(profile, cat) {
  const s = profile.scope || {};
  if (s.kind === 'items') return (s.ids || []).slice(0, L.MAX_ITEMS);
  if (s.kind === 'category') return (cat.types.get(s.type) || []).slice(0, L.MAX_ITEMS);
  return [];
}

module.exports = { get, ensure, patch, setKey, removeKey, keyOf, itemIds, fresh, clone };
