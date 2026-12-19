require('dotenv').config();
const { Client, GatewayIntentBits, Options, Events } = require('discord.js');
const db = require('./src/db');
const crypto = require('./src/crypto');
const scan = require('./src/scan');
const lifecycle = require('./src/lifecycle');
const { handle } = require('./src/interactions');

for (const k of ['DISCORD_TOKEN', 'GUILD_ID', 'CATEGORY_ID', 'MONGODB_URI', 'MAIN_MONGODB_URI', 'ENCRYPTION_KEY']) {
  if (!(process.env[k] || '').trim()) { console.error(`Missing ${k} in .env`); process.exit(1); }
}
crypto.check(); // fails fast on a bad ENCRYPTION_KEY

// Memory-lean client (Discloud 100 MB): only the Guilds intent and nothing cached that we don't use.
const client = new Client({
  intents: [GatewayIntentBits.Guilds],
  makeCache: Options.cacheWithLimits({
    MessageManager: 0, PresenceManager: 0, GuildMemberManager: 0, UserManager: 0, ReactionManager: 0,
    ReactionUserManager: 0, ThreadManager: 0, GuildEmojiManager: 0, GuildStickerManager: 0, GuildScheduledEventManager: 0,
    StageInstanceManager: 0, VoiceStateManager: 0, GuildInviteManager: 0, GuildBanManager: 0, BaseGuildEmojiManager: 0,
  }),
});

client.once(Events.ClientReady, async () => {
  console.log(`[bot] ${client.user.tag} ready`);
  await db.init();
  await lifecycle.cleanupOrphans(client).catch((e) => console.error('[cleanup]', e.message));
  scan.start(client);
  setInterval(() => { const m = process.memoryUsage(); console.log(`[mem] rss ${(m.rss / 1048576).toFixed(0)} MB · heap ${(m.heapUsed / 1048576).toFixed(0)} MB`); }, 5 * 60000).unref();
});
client.on('interactionCreate', (i) => handle(client, i));

const shutdown = async () => { scan.stop(); await db.close(); client.destroy(); process.exit(0); };
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
process.on('unhandledRejection', (e) => console.error('[unhandled]', e));

client.login(process.env.DISCORD_TOKEN);
