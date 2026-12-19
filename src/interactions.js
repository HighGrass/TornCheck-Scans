const { MessageFlags } = require('discord.js');
const ui = require('./ui');
const { ID } = ui;
const sessions = require('./sessions');
const profiles = require('./profiles');
const catalogue = require('./catalogue');
const lifecycle = require('./lifecycle');
const plan = require('./plan');
const torn = require('./torn');
const L = require('./limits');
const dealButtons = require('./dealButtons');

const EPH = MessageFlags.Ephemeral;
const KEY_RE = /^[A-Za-z0-9]{16}$/;

/** The session whose channel this interaction happened in, only for its owner. Using it counts as "use". */
function owned(i) {
  const s = sessions.byChannel(i.channelId);
  if (!s) return null;
  if (s.discordId !== i.user.id) return 'other';
  sessions.touch(s);
  return s;
}
const num = (v, lo, hi) => { const n = Number(String(v).replace(',', '.').trim()); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };

async function onCommand(client, i) {
  const action = i.options.getString('action') || 'open';
  await i.deferReply({ flags: EPH });
  const s = sessions.get(i.user.id);
  if (s) sessions.touch(s);
  if (action === 'open') return lifecycle.open(client, i);
  if (action === 'status') {
    if (!s) return i.editReply('You have no open scan. Use `/scan` to start one.');
    return i.editReply(`Scan open in <#${s.channelId}> · ${s.status} · ${Object.keys(s.deals).length} live deal(s) · closes <t:${Math.floor(sessions.idleEndsAt(s) / 1000)}:R> if unused.`);
  }
  if (action === 'stop') {
    if (!s) return i.editReply('You have no open scan.');
    await lifecycle.stopFor(client, i.user.id, 'stopped by user');
    return i.editReply('✅ Scan stopped and channel deleted. Your settings are saved for next time.');
  }
  if (action === 'remove-key') {
    if (s) await lifecycle.stopFor(client, i.user.id, 'key removed');
    await profiles.removeKey(i.user.id);
    return i.editReply('🗑️ Your Torn API key was removed from my database. Remember you can also delete it in Torn.');
  }
}

async function saveKey(client, i) {
  await i.deferReply({ flags: EPH });
  const key = i.fields.getTextInputValue('key').trim();
  if (!KEY_RE.test(key)) return i.editReply('That does not look like a Torn API key (16 letters/numbers).');
  let linked;
  try { linked = await plan.linkedTornId(i.user.id); }
  catch (e) { console.error('[saveKey] could not read linked Torn ID:', e.message); return i.editReply(lifecycle.CHECK_FAILED); }
  if (!linked) return i.editReply(lifecycle.NOT_LINKED);
  let who;
  try { who = await torn.whoami(key); }
  catch (e) { return i.editReply(torn.isKeyDead(e) ? 'Torn rejected this key.' : '⚠️ Torn did not answer. Try again in a minute.'); }
  if (who.tornId !== linked) return i.editReply('That key belongs to a different Torn account than the one linked to your Discord with `/link`.');

  await profiles.setKey(i.user.id, who.tornId, who.name, key);
  const s = sessions.get(i.user.id);
  if (s) {                                   // changing the key of an open session: resume
    sessions.touch(s); s.paused = null; s.nextAt = Date.now(); s.status = 'Key updated.';
    await ui.refresh(client, s, true);
    return i.editReply('✅ Key saved. Scanning resumes.');
  }
  return lifecycle.open(client, i);
}

async function onPanel(client, i, s) {
  const id = i.customId;
  const profile = await profiles.get(s.discordId);
  if (id === ID.items) return i.showModal(ui.itemsModal(profile));
  if (id === ID.settings) return i.showModal(ui.settingsModal(profile));
  if (id === ID.key) return i.showModal(ui.keyModal());
  if (id === ID.weights) return i.reply({ flags: EPH, content: 'Which criterion do you want to change?', components: [ui.weightsSelect(profile)] });
  if (id === ID.cat) {
    await i.deferReply({ flags: EPH });
    const cat = await catalogue.load(profiles.keyOf(profile)).catch(() => null);
    if (!cat) return i.editReply('Could not load the item list from Torn. Try again in a minute.');
    return i.editReply({ content: `Pick a category. I scan its ${L.MAX_ITEMS} most valuable items.`, components: [ui.categorySelect(cat)] });
  }
  if (id === ID.mute) { await profiles.patch(s.discordId, { mute: !profile.mute }); await i.deferUpdate(); return ui.refresh(client, s, true); }
  if (id === ID.reset) {
    const f = profiles.fresh(s.discordId);
    await profiles.patch(s.discordId, { buy: f.buy, settings: f.settings });
    await i.deferUpdate(); s.nextAt = Date.now(); return ui.refresh(client, s, true);
  }
  if (id === ID.stop) return i.reply({ flags: EPH, content: 'Close your scan channel now? Your settings are kept.', components: [ui.stopConfirm()] });
}

async function onOther(client, i, s) {
  const id = i.customId;
  if (id === ID.stopYes) { await i.update({ content: 'Closing…', components: [] }); return lifecycle.stopFor(client, s.discordId, 'stopped by user'); }
  if (id === ID.catSel) {
    await profiles.patch(s.discordId, { scope: { kind: 'category', type: i.values[0] } });
    s.nextAt = Date.now(); s.deals = await dropAll(client, s);
    await i.update({ content: `✅ Scanning category **${i.values[0]}**.`, components: [] }); return ui.refresh(client, s, true);
  }
  if (id === ID.wSel) {
    const profile = await profiles.get(s.discordId);
    return i.showModal(ui.weightModal(i.values[0], profile));
  }
  if (id === ID.itemsModal) {
    await i.deferReply({ flags: EPH });
    const profile = await profiles.get(s.discordId);
    const cat = await catalogue.load(profiles.keyOf(profile)).catch(() => null);
    if (!cat) return i.editReply('Could not load the item list from Torn. Try again in a minute.');
    const { found, missing } = catalogue.resolve(cat, i.fields.getTextInputValue('items'));
    const ids = found.slice(0, L.MAX_ITEMS);
    if (!ids.length) return i.editReply(`I found no item. Not recognised: ${missing.join(', ')}`);
    await profiles.patch(s.discordId, { scope: { kind: 'items', ids } });
    s.nextAt = Date.now(); s.deals = await dropAll(client, s);
    await ui.refresh(client, s, true);
    return i.editReply(`✅ Scanning: ${ids.map((x) => catalogue.nameOf(cat, x)).join(', ')}` +
      (found.length > L.MAX_ITEMS ? `\n⚠️ Only the first ${L.MAX_ITEMS} were kept.` : '') + (missing.length ? `\n❓ Not recognised: ${missing.join(', ')}` : ''));
  }
  if (id === ID.setModal) {
    const v = { minShowScore: num(i.fields.getTextInputValue('minShowScore'), 0, 100), fee: num(i.fields.getTextInputValue('fee'), 0, 100),
      trendUp: num(i.fields.getTextInputValue('trendUp'), 0.1, 1000), trendDown: num(i.fields.getTextInputValue('trendDown'), 0.1, 1000) };
    if (Object.values(v).some((x) => x == null)) return i.reply({ flags: EPH, content: '⚠️ Invalid number. Score 0-100, fee 0-100, trend 0.1-1000.' });
    const profile = await profiles.get(s.discordId);
    await profiles.patch(s.discordId, { settings: { ...profile.settings, ...v } });
    await i.deferUpdate(); s.nextAt = Date.now(); return ui.refresh(client, s, true);
  }
  if (id.startsWith(ID.wModal)) {
    const k = id.slice(ID.wModal.length);
    if (!ui.CRITERIA[k]) return i.reply({ flags: EPH, content: 'Unknown criterion.' });
    const iv = num(i.fields.getTextInputValue('i'), 0, 1e12), w = num(i.fields.getTextInputValue('w'), 0, 100);
    if (iv == null || w == null) return i.reply({ flags: EPH, content: '⚠️ Invalid number. Ideal ≥ 0, weight 0-100.' });
    const profile = await profiles.get(s.discordId);
    if (!profile.buy[k]) return i.reply({ flags: EPH, content: 'Unknown criterion.' });
    profile.buy[k] = { i: iv, w };
    await profiles.patch(s.discordId, { buy: profile.buy });
    await i.deferUpdate().catch(() => i.reply({ flags: EPH, content: 'Saved.' }));
    s.nextAt = Date.now(); return ui.refresh(client, s, true);
  }
}

/** Changing what is scanned removes the old deal messages (they no longer belong to the profile). */
async function dropAll(client, s) {
  const ch = await client.channels.fetch(s.channelId).catch(() => null);
  if (ch) for (const d of Object.values(s.deals)) await ch.messages.delete(d.messageId).catch(() => {});
  s.sig = '';
  return {};
}

async function handle(client, i) {
  try {
    if (i.isChatInputCommand() && i.commandName === 'scan') return await onCommand(client, i);
    // key entry started from the ephemeral /scan reply (no channel yet)
    if (i.isButton() && i.customId === ID.openKey) return await i.showModal(ui.keyModal());
    if (i.isModalSubmit() && i.customId === ID.keyModal) return await saveKey(client, i);

    const s = owned(i);
    if (!s) return;                                   // not one of our channels
    if (s === 'other') return await i.reply({ flags: EPH, content: 'This is someone else\'s scan channel.' });
    if (i.isButton() && i.customId.startsWith(dealButtons.MORE_ID)) return await dealButtons.onMore(i, s);
    if (i.isButton() && i.customId.startsWith(dealButtons.CHART_ID)) return await dealButtons.onChart(i, s);
    if (i.isButton() && i.customId.startsWith('scan:') && ![ID.stopYes].includes(i.customId)) return await onPanel(client, i, s);
    if (i.customId && i.customId.startsWith('scan:')) return await onOther(client, i, s);
  } catch (e) {
    console.error('[interaction]', e);
    const msg = { flags: EPH, content: '⚠️ Something went wrong. Try again.' };
    try { if (i.deferred || i.replied) await i.editReply(msg); else await i.reply(msg); } catch { /* expired */ }
  }
}

module.exports = { handle };
