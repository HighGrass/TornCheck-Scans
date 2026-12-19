// Who is Prime and which Torn account is linked. Reads the main bot's collections (read-only).
const { main } = require('./db');

const bypass = () => new Set(String(process.env.BYPASS_IDS || '').split(/[\s,;]+/).filter(Boolean));

/**
 * Torn ID linked with /link in the main bot, or null when there is genuinely no link.
 * THROWS if the main DB cannot be read (wrong DB name, missing permission, network), so callers
 * can tell "not linked" apart from "could not check".
 */
async function linkedTornId(discordId) {
  const p = await main.profiles.findOne({ _id: String(discordId) }, { projection: { tornId: 1 } });
  const n = p && typeof p.tornId === 'string' && /^\d+$/.test(p.tornId) ? Number(p.tornId) : p && p.tornId;
  if (Number.isInteger(n) && n > 0) return n;
  // Diagnostic: say WHY there is no link (wrong DB name = empty DB, profile missing, or tornId empty).
  const total = await main.profiles.estimatedDocumentCount().catch(() => -1);
  console.warn(`[plan] no Torn link for ${discordId}: db=${main.profiles.dbName} collection=${main.profiles.collectionName} docs=${total} profileFound=${!!p} tornId=${p ? JSON.stringify(p.tornId) : 'n/a'}`);
  return null;
}

/**
 * true / false, or null when it could not be checked.
 * Prime = active Prime (or higher) subscription, or the Prime role in the server.
 */
async function isPrime(discordId, guild) {
  if (bypass().has(discordId)) return true;
  try {
    const s = await main.subscriptions.findOne({ _id: discordId }, { projection: { plan: 1, expiresAt: 1 } });
    if (s && s.plan === 'prime' && s.expiresAt > new Date()) return true;
  } catch (e) { console.error('[plan] db:', e.message); return null; }
  const roleId = (process.env.PRIME_ROLE_ID || '').trim();
  if (roleId && guild) {
    try {
      const m = await guild.members.fetch(discordId);
      if (m.roles.cache.has(roleId)) return true;
    } catch (e) { if (e.code !== 10007) { console.error('[plan] role:', e.message); return null; } }
  }
  return false;
}

module.exports = { isPrime, linkedTornId };
