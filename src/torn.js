// Torn API calls made with the USER's own key. One spacing queue per key (never mixes keys).
const L = require('./limits');

const gates = new Map(); // key -> { next }
async function slot(key) {
  const g = gates.get(key) || { next: 0 };
  gates.set(key, g);
  const wait = Math.max(0, g.next - Date.now());
  g.next = Math.max(g.next, Date.now()) + 60000 / L.TORN_RPM;
  if (wait) await new Promise((r) => setTimeout(r, wait));
}
const forget = (key) => gates.delete(key);

class TornError extends Error {
  constructor(code, msg) { super(`Torn ${code}: ${msg}`); this.code = code; }
}
// 2 incorrect key · 10 owner in federal jail/ banned · 13 inactive owner · 16 access level too low · 18 paused key
const KEY_DEAD = new Set([2, 10, 13, 16, 18]);
const isKeyDead = (e) => e && KEY_DEAD.has(e.code);

async function get(url, key, { skipSlot = false } = {}) {
  if (!skipSlot) await slot(key);
  const res = await fetch(url, { headers: { Authorization: 'ApiKey ' + key }, signal: AbortSignal.timeout(15000) });
  if (res.status === 429) throw new TornError(5, 'Too many requests');
  const j = await res.json().catch(() => null);
  if (!j) throw new TornError(0, 'bad response');
  if (j.error) throw new TornError(j.error.code, j.error.error);
  return j;
}

/** { tornId, name } of the key's owner. */
async function whoami(key) {
  const j = await get('https://api.torn.com/v2/user/basic', key);
  const p = j.profile || j;
  return { tornId: Number(p.id != null ? p.id : p.player_id), name: String(p.name || '') };
}

/** Live Item Market listings, same shape as the main bot's fetchItem(). */
async function fetchItem(id, key) {
  const j = await get(`https://api.torn.com/v2/market/${id}/itemmarket?limit=15`, key);
  const m = j.itemmarket || {};
  const avg = Number(m.item && m.item.average_price) || 0;
  const listings = (m.listings || [])
    .map((l) => ({ price: Number(l.price), amount: Number(l.amount), source: 'Market',
      link: `https://www.torn.com/page.php?sid=ItemMarket#/market/view=search&itemID=${id}` }))
    .filter((l) => l.price > 0 && l.amount > 0).sort((a, b) => a.price - b.price);
  return { id, name: (m.item && m.item.name) || `Item ${id}`, avg, listings, at: Date.now() };
}

/** Whole item catalogue (id, name, type, value). Used for categories and item search. */
const items = (key) => get('https://api.torn.com/v2/torn/items', key);

module.exports = { whoami, fetchItem, items, forget, isKeyDead, TornError };
