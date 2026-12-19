// How many Scan Machines a user has (read-only, from the main bot's DB).
//   1 included with an active Prime + the purchased ones that have not expired, never more than MAX_MACHINES.
// Each machine = REQ_PER_MACHINE Torn requests/min = ITEMS_PER_MACHINE items per cycle.
const { main } = require('./db');
const plan = require('./plan');
const L = require('./limits');

/**
 * { total, included, purchased, items, rpm, degraded } or null when the plan could not be checked.
 * degraded = the purchased machines could not be read (only the Prime one is counted).
 */
async function of(discordId, guild) {
  const prime = await plan.isPrime(discordId, guild);
  if (prime === null) return null;
  const included = prime ? 1 : 0;
  let purchased = 0, degraded = false;
  try {
    const doc = await main.machines.findOne({ _id: String(discordId) }, { projection: { slots: 1 } });
    const now = new Date();
    purchased = ((doc && doc.slots) || []).filter((x) => x && x.expiresAt > now).length;
  } catch (e) { degraded = true; console.error('[machines] could not read scan_machines:', e.message); }
  const total = Math.min(L.MAX_MACHINES, included + purchased);
  return { total, included, purchased, items: total * L.ITEMS_PER_MACHINE, rpm: total * L.REQ_PER_MACHINE, degraded };
}

module.exports = { of };
