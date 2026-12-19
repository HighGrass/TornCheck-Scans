// Item names and categories (Torn "type"). The main bot does not store the type, so we load it here.
const torn = require('./torn');
const L = require('./limits');

let cat = { at: 0, byId: new Map(), types: new Map() }; // types: type -> [ids sorted by value desc]
let loading = null;

async function load(key) {
  if (cat.byId.size && Date.now() - cat.at < L.CATALOGUE_TTL_MS) return cat;
  if (loading) return loading;
  loading = (async () => {
    const j = await torn.items(key);
    const list = Array.isArray(j.items) ? j.items : Object.entries(j.items || {}).map(([id, v]) => ({ id: Number(id), ...v }));
    const byId = new Map(), types = new Map();
    for (const it of list) {
      const value = Number(it.value && typeof it.value === 'object' ? it.value.market_price : it.market_value) || 0;
      if (!it.name || !(value > 0) || it.is_tradable === false || it.tradeable === false) continue;
      const type = String(it.type || 'Other');
      byId.set(Number(it.id), { id: Number(it.id), name: it.name, type, value });
      (types.get(type) || types.set(type, []).get(type)).push(Number(it.id));
    }
    for (const ids of types.values()) ids.sort((a, b) => byId.get(b).value - byId.get(a).value);
    if (!byId.size) throw new Error('empty catalogue');
    cat = { at: Date.now(), byId, types };
    return cat;
  })().finally(() => { loading = null; });
  return loading;
}

/** Categories with at least one item, biggest first (Discord select menus hold 25). */
const categories = (c) => [...c.types].map(([t, ids]) => ({ type: t, count: ids.length })).sort((a, b) => b.count - a.count).slice(0, 25);

/** "Xanax, 206, Dahlia" -> { found: [ids], missing: [text] }. Exact name or id first, else a unique "contains". */
function resolve(c, text) {
  const found = [], missing = [];
  const all = [...c.byId.values()];
  for (const raw of String(text).split(/[,\n;]+/).map((s) => s.trim()).filter(Boolean)) {
    const n = Number(raw);
    let hit = Number.isInteger(n) ? c.byId.get(n) : null;
    if (!hit) {
      const q = raw.toLowerCase();
      hit = all.find((x) => x.name.toLowerCase() === q);
      if (!hit) { const part = all.filter((x) => x.name.toLowerCase().includes(q)); if (part.length === 1) hit = part[0]; }
    }
    if (hit) found.push(hit.id); else missing.push(raw);
  }
  return { found: [...new Set(found)], missing };
}

const nameOf = (c, id) => (c.byId.get(id) || {}).name || `Item ${id}`;

module.exports = { load, categories, resolve, nameOf };
