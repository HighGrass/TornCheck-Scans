// The control panel (first message of the private channel) and the modals / menus behind its buttons.
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const profiles = require('./profiles');
const catalogue = require('./catalogue');
const sessions = require('./sessions');
const L = require('./limits');

const ID = {
  items: 'scan:items', cat: 'scan:cat', weights: 'scan:w', settings: 'scan:set', mute: 'scan:mute',
  key: 'scan:key', reset: 'scan:reset', stop: 'scan:stop', stopYes: 'scan:stopyes',
  catSel: 'scan:catsel', wSel: 'scan:wsel', wModal: 'scan:wmodal:', setModal: 'scan:setmodal',
  itemsModal: 'scan:itemsmodal', keyModal: 'scan:keymodal', openKey: 'scan:openkey',
};
const CRITERIA = {
  stab: 'Stability', roi: 'ROI %', prof: 'Profit $', qty: 'Units', inv: 'Investment $', net: 'Net profit $',
  gap: 'Gap %', wall: 'Walls %', trend: '7d trend', fresh: 'Age (min)', src: 'Bazaar source score',
};

const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const rows = (profile) => [
  new ActionRowBuilder().addComponents(btn(ID.items, 'Items'), btn(ID.cat, 'Category'), btn(ID.weights, 'Score weights'), btn(ID.settings, 'Settings')),
  new ActionRowBuilder().addComponents(
    btn(ID.mute, profile && profile.mute ? '🔔 Unmute pings' : '🔕 Mute pings'), btn(ID.key, 'API key'),
    btn(ID.reset, 'Reset score'), btn(ID.stop, 'Stop & close', ButtonStyle.Danger)),
];

async function scopeText(profile, key) {
  const s = profile.scope || {};
  if (s.kind === 'items') {
    const cat = await catalogue.load(key).catch(() => null);
    return (s.ids || []).map((id) => (cat ? catalogue.nameOf(cat, id) : `#${id}`)).join(', ') || '—';
  }
  if (s.kind === 'category') return `Category **${s.type}** (top ${L.MAX_ITEMS} by value)`;
  return '_nothing chosen yet — press **Items** or **Category**_';
}

async function panelEmbed(s, profile) {
  const key = profiles.keyOf(profile);
  const w = Object.entries(profile.buy).filter(([, v]) => Number(v.w) > 0).map(([k, v]) => `${k} ${v.w}`).join(' · ');
  const st = profile.settings;
  return new EmbedBuilder().setColor(s.paused ? 0xe74c3c : 0x2ecc71).setTitle('🔎 Your personal scan')
    .setDescription([
      `**Scanning:** ${await scopeText(profile, key)}`,
      `**Status:** ${s.status}${s.lastCycleAt ? ` · last check <t:${Math.floor(s.lastCycleAt / 1000)}:R>` : ''}`,
      `**Live deals:** ${Object.keys(s.deals).length}/${L.MAX_DEALS} · **Every:** ${L.INTERVAL_S}s · **Pings:** ${profile.mute ? 'muted' : 'on'}`,
      `**Min score:** ${st.minShowScore} · **Fee:** ${st.fee}% · **Torn account:** ${profile.tornName || '—'} [${profile.tornId}]`,
      `**Score weights:** ${w || '—'}`,
      '',
      `⏳ Closes <t:${Math.floor(sessions.idleEndsAt(s) / 1000)}:R> unless you use a button (any button resets it).`,
      'Results also show in the userscript → **My scan**.',
    ].join('\n'));
}

async function panelMessage(s, profile) { return { embeds: [await panelEmbed(s, profile)], components: rows(profile) }; }

/** Edit the panel, only when something visible changed. */
async function refresh(client, s, force = false) {
  const profile = await profiles.get(s.discordId);
  if (!profile) return;
  const sig = [s.status, s.paused, Object.keys(s.deals).length, JSON.stringify([profile.scope, profile.buy, profile.settings, profile.mute]), Math.floor(sessions.idleEndsAt(s) / 60000)].join('|');
  if (!force && sig === s.panelSig) return;
  s.panelSig = sig;
  const ch = await client.channels.fetch(s.channelId).catch(() => null);
  if (ch) await ch.messages.edit(s.panelId, await panelMessage(s, profile)).catch((e) => console.error('[ui] panel:', e.message));
}

// ---- modals / menus ----
const input = (id, label, value, { style = TextInputStyle.Short, required = true, placeholder, max = 100 } = {}) =>
  new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style)
    .setRequired(required).setMaxLength(max).setValue(String(value ?? '')).setPlaceholder(placeholder || ''));

const keyModal = () => new ModalBuilder().setCustomId(ID.keyModal).setTitle('Your Torn API key')
  .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('key').setLabel('API key (Limited access is enough)')
    .setStyle(TextInputStyle.Short).setRequired(true).setMinLength(16).setMaxLength(16)));

const itemsModal = (profile) => new ModalBuilder().setCustomId(ID.itemsModal).setTitle(`Items to scan (max ${L.MAX_ITEMS})`)
  .addComponents(input('items', 'Item names or IDs, separated by commas', '', { style: TextInputStyle.Paragraph, placeholder: 'Xanax, Dahlia, 206', max: 400 }));

const settingsModal = (p) => new ModalBuilder().setCustomId(ID.setModal).setTitle('Score settings').addComponents(
  input('minShowScore', 'Minimum score to show (0-100)', p.settings.minShowScore),
  input('fee', 'Resale fee % (0-100)', p.settings.fee),
  input('trendUp', 'Weekly rise % that scores 100', p.settings.trendUp),
  input('trendDown', 'Weekly fall % that scores 0', p.settings.trendDown));

const weightsSelect = (p) => new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(ID.wSel)
  .setPlaceholder('Pick a criterion to edit')
  .addOptions(Object.entries(CRITERIA).map(([k, label]) => ({ label, value: k, description: `ideal ${p.buy[k].i} · weight ${p.buy[k].w}${Number(p.buy[k].w) ? '' : ' (off)'}` }))));

const weightModal = (k, p) => new ModalBuilder().setCustomId(ID.wModal + k).setTitle(CRITERIA[k]).addComponents(
  input('i', k === 'trend' ? 'Ideal (unused, see Settings)' : 'Ideal value (scores 100)', p.buy[k].i),
  input('w', 'Weight (0 = off)', p.buy[k].w));

const categorySelect = (cat) => new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(ID.catSel)
  .setPlaceholder('Choose a category').addOptions(catalogue.categories(cat).map((c) => ({ label: c.type, value: c.type, description: `${c.count} items` }))));

const stopConfirm = () => new ActionRowBuilder().addComponents(btn(ID.stopYes, 'Yes, close it', ButtonStyle.Danger));
const keyButton = () => new ActionRowBuilder().addComponents(btn(ID.openKey, '🔑 Enter API key', ButtonStyle.Primary));

module.exports = { ID, CRITERIA, refresh, panelMessage, keyModal, itemsModal, settingsModal, weightsSelect, weightModal, categorySelect, stopConfirm, keyButton };
