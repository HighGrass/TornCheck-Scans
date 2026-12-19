// Same database for both bots by default: MAIN_MONGODB_URI / MAIN_MONGODB_DB are optional and fall back to MONGODB_URI / MONGODB_DB.
// Two connections: our own DB (read + write) and the main bot's DB (READ-ONLY user, never written to).
const { MongoClient } = require('mongodb');

const own = {}, main = {};
let clients = [];

async function init() {
  const mk = (uri) => new MongoClient(uri, { maxPoolSize: 3 });
  const mainUri = process.env.MAIN_MONGODB_URI || process.env.MONGODB_URI;   // same cluster by default
  const a = mk(process.env.MONGODB_URI), b = mainUri === process.env.MONGODB_URI ? a : mk(mainUri);
  await Promise.all([a.connect(), b === a ? null : b.connect()]);
  clients = b === a ? [a] : [a, b];
  const o = a.db(process.env.MONGODB_DB || 'torn_scan');
  own.profiles = o.collection('scan_profiles');   // _id = discordId  (keeps the profile after the channel closes)
  own.sessions = o.collection('scan_sessions');   // _id = discordId  (one live session per user)
  own.results = o.collection('scan_results');     // _id = tornId     (read by TornCheckAPI /api/scan)
  await own.results.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });   // cleanup if the bot crashes
  await own.sessions.createIndex({ channelId: 1 });
  const m = b.db(process.env.MAIN_MONGODB_DB || process.env.MONGODB_DB || 'torn_market');
  main.latest = m.collection('market_latest');
  main.snapshots = m.collection('market_snapshots');
  main.subscriptions = m.collection('subscriptions');
  main.profiles = m.collection('balance_profiles');   // _id = discordId, tornId
  main.machines = m.collection('scan_machines');      // _id = discordId, slots: [{ expiresAt }]  (purchased Scan Machines)
}
const close = () => Promise.all(clients.map((c) => c.close().catch(() => {})));

module.exports = { init, close, own, main };
