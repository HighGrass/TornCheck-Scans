// The scan loop. One global loop runs the sessions ONE AT A TIME (low RAM, ordered Torn requests).
//   1. candidates come from the main bot's DB (includes bazaar + history metrics)
//   2. only the items that pass the user's score are confirmed live with the user's own Torn key
//   3. messages follow the deals.js model: one per item, edited while it exists, deleted when it goes
//   4. the same offers (with the user's own score) are written to scan_results for the userscript
const crypto = require('crypto');
const { enrich, computeScore, explain } = require('./lib/score');
const { headline, proposalBlock, embedFor } = require('./lib/format');
const L = require('./limits');
const sessions = require('./sessions');
const profiles = require('./profiles');
const catalogue = require('./catalogue');
const mainData = require('./mainData');
const torn = require('./torn');
const machines = require('./machines');
const { own } = require('./db');
const ui = require('./ui');
const { moreRow } = require('./dealButtons');

const KEY_DEAD_TEXT = '🔑 Torn rejected your API key, so I stopped scanning. Press **API key** in the panel to enter a new one.';
const UNKNOWN_CHANNEL = 10003, UNKNOWN_MESSAGE = 10008;
const num = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const r1 = (v) => (num(v) == null ? null : Math.round(Number(v) * 10) / 10);
const r0 = (v) => (num(v) == null ? null : Math.round(Number(v)));

/** Bazaar data can't be confirmed with the user's key, so old bazaar data is ignored. */
function dropOldBazaar(it) {
  if (!it || !it.listings.some((l) => l.source === 'Bazaar')) return it;
  if (it.bazAt && Date.now() - it.bazAt <= L.BAZAAR_MAX_MS) return it;
  return { ...it, listings: it.listings.filter((l) => l.source !== 'Bazaar') };
}

/** Every offer with positive net and score >= threshold, best first. */
function offersOf(it, cfg, threshold) {
  const out = [];
  for (const l of it.listings || []) {
    const o = enrich(it, l, cfg.settings);
    if (!(o.net > 0)) continue;
    const ex = explain(o, cfg.buy, cfg.settings);
    if (ex.score < threshold) continue;
    out.push({ it, o, ex, score: ex.score });
  }
  return out.sort((a, b) => b.score - a.score || b.o.net - a.o.net);
}

function pack(o, ex) {
  const pts = {};
  ex.rows.forEach((r) => { if (r.state === 'ok') pts[r.k] = r1(r.pts); });
  const out = {
    score: r1(ex.score), price: o.price, qty: o.qty, source: o.source,
    investment: r0(o.investment), profit: r0(o.profit), net: r0(o.net), roi: r1(o.roiPct), unitNet: r0(o.unitNet),
    ref: r0(o.refAvg), refSource: o.refSource || null,
    gap: r1(o.gapPct), gapMin: !!o.gapMin, wall: r1(o.wallPct), aboveWall: !!o.aboveWall, pts,
  };
  if (o.who) out.who = String(o.who).slice(0, 80);
  if (o.link) out.link = String(o.link).slice(0, 300);
  if (o.seen) out.seen = Math.round(o.seen);
  return out;
}

// ---- Discord messages (deals.js model) ----
const checkedAt = (r) => (r.o.source === 'Bazaar' && r.it.bazAt) || r.it.at || Date.now();
const message = (s, r, text, mute) => ({
  ...headline(mute ? null : s.discordId, r), embeds: [embedFor(r, text, checkedAt(r))], components: [moreRow(r.it.id)],
});

async function removeDeal(channel, s, key) {
  try { await channel.messages.delete(s.deals[key].messageId); }
  catch (e) { if (e.code !== UNKNOWN_MESSAGE) return console.error('[scan] delete:', e.message); }
  delete s.deals[key];
}

/** Live deal messages allowed in the channel: 10 per machine. */
const dealsCap = (s) => L.DEALS_PER_MACHINE * Math.max(1, (s.machines && s.machines.total) || 1);

/** Room for a new deal: if full, drop the worst one, only if strictly worse than the new one. */
async function makeRoom(channel, s, score) {
  if (Object.keys(s.deals).length < dealsCap(s)) return true;
  const [worstKey, worst] = Object.entries(s.deals).sort((a, b) => (a[1].score ?? -1) - (b[1].score ?? -1))[0] || [];
  if (!worst || (worst.score ?? -1) >= score) return false;
  await removeDeal(channel, s, worstKey);
  return Object.keys(s.deals).length < dealsCap(s);
}

async function syncItem(channel, s, id, r, mute) {
  const key = String(id), deal = s.deals[key];
  if (deal && !r) return removeDeal(channel, s, key);
  if (deal) {
    deal.score = r.score; deal.r = r;          // latest offer, used by the See more / View chart buttons
    const text = proposalBlock(r);
    if (text !== deal.text || checkedAt(r) !== deal.checkedAt || r.o.source !== deal.source) {
      try {
        await channel.messages.edit(deal.messageId, message(s, r, text, mute)); // edits never ping again
        Object.assign(deal, { text, source: r.o.source, checkedAt: checkedAt(r) });
      } catch (e) {
        if (e.code === UNKNOWN_MESSAGE) delete s.deals[key]; else console.error('[scan] edit:', e.message);
      }
    }
  } else if (r && await makeRoom(channel, s, r.score)) {
    const text = proposalBlock(r);
    const msg = await channel.send(message(s, r, text, mute)); // new deal = the only message that pings
    s.deals[key] = { itemId: id, source: r.o.source, score: r.score, messageId: msg.id, text, checkedAt: checkedAt(r), r };
  }
}

// ---- results for the userscript ----
async function writeResults(s, items) {
  const idleEndsAt = sessions.idleEndsAt(s);
  const flat = [];
  items.forEach((d) => d.offers.forEach((o) => flat.push({ d, o })));
  flat.sort((a, b) => b.o.score - a.o.score);
  const keep = new Set(flat.slice(0, L.RESULTS_MAX_OFFERS).map((x) => x.o));
  const docs = items.map((d) => ({ ...d, offers: d.offers.filter((o) => keep.has(o)) })).filter((d) => d.offers.length);
  const sig = crypto.createHash('sha1').update(JSON.stringify([docs, idleEndsAt])).digest('hex');
  if (sig === s.sig) return;
  s.sig = sig;
  await own.results.replaceOne({ _id: s.tornId }, {
    _id: s.tornId, discordId: s.discordId, at: Date.now(), idleEndsAt,
    expireAt: new Date(idleEndsAt + 10 * 60000), // TTL index: removed even if the bot crashes
    count: docs.reduce((n, d) => n + d.offers.length, 0), items: docs,
  }, { upsert: true });
}

// ---- closing ----
async function close(client, s, why) {
  console.log(`[scan] closing ${s.discordId}: ${why}`);
  await sessions.drop(s);
  const ch = await client.channels.fetch(s.channelId).catch(() => null);
  if (ch) await ch.delete(`scan session closed: ${why}`).catch((e) => console.error('[scan] channel delete:', e.message));
}

async function pause(client, s, reason, text) {
  s.paused = reason; s.status = text;
  const ch = await client.channels.fetch(s.channelId).catch(() => null);
  if (ch) await ch.send({ content: `<@${s.discordId}> ${text}`, allowedMentions: { users: [s.discordId], parse: [] } }).catch(() => {});
  await ui.refresh(client, s).catch(() => {});
}

// ---- one cycle for one session ----
async function cycle(client, s) {
  const guild = client.guilds.cache.get(process.env.GUILD_ID);
  if (Date.now() - s.lastPrimeAt >= L.PRIME_CHECK_MS) {      // machines can expire or be bought while the scan runs
    const m = await machines.of(s.discordId, guild);
    if (m === null || (m.degraded && !m.total)) return;      // could not check: try again next time
    if (!m.total) return close(client, s, 'no Scan Machines left');
    s.machines = m; s.lastPrimeAt = Date.now();
  }
  const channel = await client.channels.fetch(s.channelId).catch((e) => (e.code === UNKNOWN_CHANNEL ? 'gone' : null));
  if (channel === 'gone') return sessions.drop(s);   // channel deleted by hand
  if (!channel) return;

  const profile = await profiles.get(s.discordId);
  const key = profiles.keyOf(profile);
  if (!key) return pause(client, s, 'key', '🔑 I can\'t use your Torn API key. Press **API key** in the panel to enter it again.');

  let cat;
  try { cat = await catalogue.load(key); }
  catch (e) {
    if (torn.isKeyDead(e)) { torn.forget(key); return pause(client, s, 'key', KEY_DEAD_TEXT); }
    console.warn('[scan] catalogue:', e.message); return;
  }
  const { ids, per } = profiles.allocate(profile, cat, s.machines.items);   // the machines' power is shared by all searches
  s.alloc = per;
  const want = new Set(ids.map(String));
  for (const k of Object.keys(s.deals)) if (!want.has(k)) await removeDeal(channel, s, k);   // search removed or its share shrank
  if (!ids.length) { s.status = 'Add a search (items or a category) to start.'; s.sig = ''; return ui.refresh(client, s).catch(() => {}); }

  const cfg = { buy: profile.buy, settings: profile.settings };
  const threshold = Number(cfg.settings.minShowScore) || 0;
  const results = [];   // per item docs for the userscript
  let keyDead = false;

  for (const id of ids) {
    let it = dropOldBazaar(await mainData.getItem(id));
    const tracked = !!s.deals[String(id)];
    if (!it) { await syncItem(channel, s, id, null, profile.mute); continue; }  // no recent data: nothing to show

    let list = offersOf(it, cfg, threshold);
    if (list.length) {
      // confirm live with the USER's key (only items that already pass this user's score)
      const maxAge = tracked ? L.SHOWN_MAX_MS : L.NEW_MAX_MS;
      const needLive = list.some((x) => x.o.source === 'Market') && Date.now() - it.at > maxAge;
      if (needLive) {
        try {
          it = mainData.withLiveMarket(it, await torn.fetchItem(id, key));
          list = offersOf(it, cfg, threshold);
        } catch (e) {
          if (torn.isKeyDead(e)) { keyDead = true; break; }
          console.warn(`[scan] confirm ${id}: ${e.message}`);
          continue;                                  // not confirmed: no new deal; a published one stays for next round
        }
      }
    }
    const best = list[0] || null;
    await syncItem(channel, s, id, best, profile.mute);
    if (list.length) {
      results.push({ _id: id, name: it.name, at: it.at, avg: r0(it.avg), trend7: r1(it.trend7), stability: r0(it.stability),
        offers: list.slice(0, 3).map((x) => pack(x.o, x.ex)) });
    }
  }

  if (keyDead) { torn.forget(key); return pause(client, s, 'key', KEY_DEAD_TEXT); }

  results.sort((a, b) => b.offers[0].score - a.offers[0].score);
  await writeResults(s, results).catch((e) => console.error('[scan] results:', e.message));
  s.cycles++; s.lastCycleAt = Date.now();
  s.status = `Scanning ${ids.length} item${ids.length === 1 ? '' : 's'} in ${per.length} search${per.length === 1 ? '' : 'es'}.`;
  await ui.refresh(client, s).catch(() => {});
}

// ---- global loop ----
let timer = null, busy = false;

async function tick(client) {
  if (busy) return;
  busy = true;
  try {
    const now = Date.now();
    for (const s of sessions.all()) {                       // idle handling first
      if (now - s.lastUse >= L.IDLE_MS) { await close(client, s, 'idle 1 h'); continue; }
      if (!s.warned && now - s.lastUse >= L.WARN_MS) {
        s.warned = true;
        const ch = await client.channels.fetch(s.channelId).catch(() => null);
        if (ch) await ch.send({ content: `<@${s.discordId}> ⏳ This channel closes in **10 minutes** if unused. Press any button in the panel to keep it open.`,
          allowedMentions: { users: [s.discordId], parse: [] } }).catch(() => {});
      }
    }
    const due = sessions.all().filter((s) => !s.paused && s.nextAt <= now).sort((a, b) => a.nextAt - b.nextAt);
    // Each session uses its own Torn key (own rate limit), so they can run side by side.
    await Promise.all(due.map(async (s) => {
      s.nextAt = Date.now() + L.INTERVAL_S * 1000;
      try { await cycle(client, s); } catch (e) { console.error(`[scan] cycle ${s.discordId}:`, e.message); }
    }));
  } finally { busy = false; }
}

const start = (client) => { timer = setInterval(() => tick(client).catch((e) => console.error('[scan] tick:', e.message)), 5000); timer.unref(); };
const stop = () => clearInterval(timer);

module.exports = { start, stop, close, cycle };
