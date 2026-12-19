// Live sessions: runtime state in memory (ids and scores only) + a small document per session for orphan cleanup.
const { own } = require('./db');
const L = require('./limits');

const live = new Map(); // discordId -> session

/**
 * { discordId, tornId, name, channelId, panelId, lastUse, warned, nextAt, paused, deals, ... }
 * machines: { total, included, purchased, items, rpm }   alloc: [{ id, wanted, scanned }] per search
 * deals: itemId -> { messageId, score, text, checkedAt, source, r }   (r = latest offer { it, o, score } for the buttons)
 */
async function add(s) {
  const session = {
    ...s, lastUse: Date.now(), warned: false, nextAt: Date.now() + 3000, paused: null,
    deals: {}, lastPrimeAt: Date.now(), sig: '', panelSig: '', cycles: 0, lastCycleAt: 0, status: 'Starting…',
  };
  live.set(s.discordId, session);
  await own.sessions.replaceOne({ _id: s.discordId }, { _id: s.discordId, tornId: s.tornId, channelId: s.channelId, createdAt: new Date() }, { upsert: true });
  return session;
}
const get = (discordId) => live.get(discordId) || null;
const byChannel = (channelId) => { for (const s of live.values()) if (s.channelId === channelId) return s; return null; };
const all = () => [...live.values()];
const count = () => live.size;
const touch = (s) => { s.lastUse = Date.now(); s.warned = false; };
const idleEndsAt = (s) => s.lastUse + L.IDLE_MS;

async function drop(s) {
  live.delete(s.discordId);
  await own.sessions.deleteOne({ _id: s.discordId }).catch(() => {});
  await own.results.deleteOne({ _id: s.tornId }).catch(() => {});
}

module.exports = { add, get, byChannel, all, count, touch, idleEndsAt, drop };
