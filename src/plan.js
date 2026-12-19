// Who is Prime and which Torn account is linked. Reads the main bot's collections (read-only).
const { main } = require('./db');

const bypass = () => new Set(String(process.env.BYPASS_IDS || '').split(/[\s,;]+/).filter(Boolean));

/** Torn ID linked with /link in the main bot, or null. */
async function linkedTornId(discordId) {
  const p = await main.profiles.findOne({ _id: discordId }, { projection: { tornId: 1 } });
  return p && Number.isInteger(p.tornId) ? p.tornId : null;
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
