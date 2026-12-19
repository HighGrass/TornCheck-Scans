// READ-ONLY access to the main bot's market data. Mirrors dataSource.js (fromDoc / withBazaar / history metrics),
// but trend7/stability are computed from market_snapshots (the main bot keeps them in a local file).
const { main } = require('./db');
const L = require('./limits');
const { centerOf } = require('./lib/pricing');

const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const MAX_AGE = () => num(process.env.MAX_AGE_MIN, 60, 5, 1440) * 60000;
const BAZ_MIN = () => num(process.env.BAZ_MIN_RATIO, 0.25, 0.01, 1);
const BAZ_MAX = () => num(process.env.BAZ_MAX_RATIO, 3, 1, 100);
const BAZ_LISTING_MIN = () => num(process.env.BAZ_MAX_LISTING_MIN, 0, 0, 100000);
const DAY = 86400000;

function withBazaar(it, b) {
  if (!b) return it;
  const anchor = centerOf(it.listings) || it.avg;
  const now = Date.now(), lo = anchor * BAZ_MIN(), hi = anchor * BAZ_MAX(), ml = BAZ_LISTING_MIN();
  const extra = (b.list || []).filter((l) => l.price >= lo && l.price <= hi && (!ml || !l.seen || (now / 1000 - l.seen) / 60 <= ml));
  return extra.length ? Object.assign({}, it, { listings: it.listings.concat(extra).sort((a, c) => a.price - c.price) }) : it;
}

// ---- trend7 / stability, same maths as history.metrics() ----
const cache = new Map(); // id -> { at, m }
async function metrics(id) {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < L.METRICS_TTL_MS) return hit.m;
  const now = Date.now();
  const rows = await main.snapshots.find({ itemId: id, collectedAt: { $gte: new Date(now - 8 * DAY) } },
    { projection: { _id: 0, collectedAt: 1, averagePrice: 1 } }).sort({ collectedAt: 1 }).toArray();
  const a = rows.filter((r) => r.averagePrice > 0).map((r) => [r.collectedAt.getTime(), r.averagePrice]);
  let m = { histDays: 0 };
  if (a.length >= 2) {
    const span = (now - a[0][0]) / DAY;
    m = { histDays: span };
    if (span >= 1) {
      const target = now - 7 * DAY;
      let base = a[0];
      for (const s of a) if (s[0] <= now - DAY && Math.abs(s[0] - target) < Math.abs(base[0] - target)) base = s;
      const days = Math.max(1, (now - base[0]) / DAY);
      m.trend7 = (a[a.length - 1][1] / base[1] - 1) * 100 * 7 / days;
      const pts = a.filter((s) => now - s[0] <= 7 * DAY).map((s) => s[1]);
      if (pts.length >= 6) {
        const mean = pts.reduce((x, y) => x + y, 0) / pts.length;
        const sd = Math.sqrt(pts.reduce((x, y) => x + (y - mean) * (y - mean), 0) / pts.length);
        m.volatility = sd / mean * 100;
        m.stability = Math.max(0, Math.min(100, 100 - m.volatility * 10));
      }
    }
  }
  cache.set(id, { at: now, m });
  if (cache.size > 500) for (const [k, v] of cache) if (now - v.at > L.METRICS_TTL_MS) cache.delete(k);
  return m;
}

/** Item as the score expects it, from the main DB (data at most MAX_AGE_MIN old), or null. */
async function getItem(id) {
  const doc = await main.latest.findOne({ itemId: Number(id) }, { projection: { _id: 0 } });
  if (!doc || !doc.market || Date.now() - doc.market.at > MAX_AGE()) return null;
  const baz = doc.bazaar && Date.now() - doc.bazaar.at <= MAX_AGE() ? doc.bazaar : null;
  return Object.assign({}, withBazaar(doc.market, baz), await metrics(Number(id)), { bazAt: baz && baz.at });
}

/** Replace the Market listings with live ones fetched with the user's key; keep the bazaar listings from the DB. */
function withLiveMarket(it, live) {
  const bazaar = it.listings.filter((l) => l.source === 'Bazaar');
  return Object.assign({}, it, {
    avg: live.avg || it.avg, at: live.at,
    listings: live.listings.concat(bazaar).sort((a, b) => a.price - b.price),
  });
}

/** Price/stock history for the chart (same query as the main bot's getItemHistory). */
const history = (id, since) => main.snapshots.find({ itemId: Number(id), collectedAt: { $gte: since } },
  { projection: { _id: 0, itemName: 1, collectedAt: 1, lowestPrice: 1, medianPrice: 1, averagePrice: 1, totalQuantity: 1 } })
  .sort({ collectedAt: 1 }).toArray();

module.exports = { getItem, withLiveMarket, history };
