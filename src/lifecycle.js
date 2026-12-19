// Creating the private channel + session, and cleaning up what a crash left behind.
const { ChannelType, OverwriteType, PermissionFlagsBits: P } = require('discord.js');
const sessions = require('./sessions');
const profiles = require('./profiles');
const plan = require('./plan');
const machines = require('./machines');
const ui = require('./ui');
const L = require('./limits');
const { own } = require('./db');

const TOPIC = 'torn-scan:'; // marks channels created by this bot (only these are ever deleted)
const LOCKED = '🖥️ You need a **Scan Machine** to scan. **Prime** includes one; you can also buy machines with `/machine buy` or in the shop (up to 5).';
const CHECK_FAILED = '⚠️ I couldn\'t check your linked Torn account right now. Try again in a minute; if it keeps happening, tell a moderator.';
const NOT_LINKED = '🔗 Link your Torn account first with `/link` in the main bot, then try again.';

async function createChannel(client, user, tornName) {
  const guild = client.guilds.cache.get(process.env.GUILD_ID) || await client.guilds.fetch(process.env.GUILD_ID);
  const me = client.user.id, staff = (process.env.STAFF_ROLE_ID || '').trim();
  const name = ('scan-' + user.username.toLowerCase().replace(/[^a-z0-9]+/g, '-')).replace(/-+$/, '').slice(0, 90) || 'scan';
  const overwrites = [
    { id: guild.id, type: OverwriteType.Role, deny: [P.ViewChannel] },
    { id: user.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.ReadMessageHistory], deny: [P.SendMessages] }, // buttons only: keeps the channel clean
    { id: me, type: OverwriteType.Member, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ManageMessages, P.ReadMessageHistory, P.ManageChannels] },
  ];
  if (staff) overwrites.push({ id: staff, type: OverwriteType.Role, allow: [P.ViewChannel, P.ReadMessageHistory] });
  return guild.channels.create({
    name, type: ChannelType.GuildText, parent: process.env.CATEGORY_ID, topic: TOPIC + user.id,
    permissionOverwrites: overwrites, reason: `Personal scan for ${tornName || user.username}`,
  });
}

/**
 * Checks (Prime, link, slots, key) and opens the session. `i` is already deferred (ephemeral).
 * Replies with editReply. Returns nothing.
 */
async function open(client, i) {
  const uid = i.user.id;
  const existing = sessions.get(uid);
  if (existing) { sessions.touch(existing); return i.editReply(`Your scan channel is already open: <#${existing.channelId}>`); }

  const m = await machines.of(uid, i.guild);
  if (m === null || (m.degraded && !m.total)) return i.editReply('⚠️ I couldn\'t check your Scan Machines right now. Try again in a minute.');
  if (!m.total) return i.editReply(LOCKED);
  let tornId;
  try { tornId = await plan.linkedTornId(uid); }
  catch (e) { console.error('[open] could not read linked Torn ID:', e.message); return i.editReply(CHECK_FAILED); }
  if (!tornId) return i.editReply(NOT_LINKED);
  if (sessions.count() >= L.MAX_SESSIONS) return i.editReply('⏳ All scan slots are in use right now. Try again in a few minutes.');

  const profile = await profiles.ensure(uid);
  if (!profiles.keyOf(profile)) {
    return i.editReply({ content: 'To scan with your own Torn account I need your API key. It is encrypted and only used for your searches.', components: [ui.keyButton()] });
  }
  const channel = await createChannel(client, i.user, profile.tornName);
  const s = await sessions.add({ discordId: uid, tornId, name: profile.tornName, channelId: channel.id, panelId: null, machines: m });
  const panel = await channel.send(await ui.panelMessage(s, await profiles.get(uid)));
  s.panelId = panel.id;
  await i.editReply(`✅ Your scan channel is ready: <#${channel.id}>`);
}

/** Close the user's session now (command, button). */
async function stopFor(client, discordId, why) {
  const s = sessions.get(discordId);
  if (!s) return false;
  await require('./scan').close(client, s, why);
  return true;
}

/** On start: remove our channels without a live session (all of them: sessions don't survive a restart) and stale docs. */
async function cleanupOrphans(client) {
  const guild = await client.guilds.fetch(process.env.GUILD_ID);
  const channels = await guild.channels.fetch();
  let n = 0;
  for (const ch of channels.values()) {
    if (ch && ch.parentId === process.env.CATEGORY_ID && typeof ch.topic === 'string' && ch.topic.startsWith(TOPIC)) {
      await ch.delete('orphan scan channel').catch((e) => console.error('[cleanup]', e.message)); n++;
    }
  }
  const d1 = await own.sessions.deleteMany({}), d2 = await own.results.deleteMany({});
  console.log(`[cleanup] ${n} channel(s), ${d1.deletedCount} session doc(s), ${d2.deletedCount} result doc(s) removed`);
}

module.exports = { open, stopFor, cleanupOrphans, LOCKED, NOT_LINKED, CHECK_FAILED };
