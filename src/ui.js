// The control panel (first message of the private channel) and the modals / menus behind its buttons.
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const profiles = require('./profiles');
const catalogue = require('./catalogue');
const sessions = require('./sessions');
const L = require('./limits');

const ID = {
  items: 'scan:items', cat: 'scan:cat', rmSearch: 'scan:rmsearch', rmSel: 'scan:rmsel', weights: 'scan:w', settings: 'scan:set', mute: 'scan:mute',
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
  new ActionRowBuilder().addComponents(btn(ID.items, '➕ Items'), btn(ID.cat, '➕ Category'), btn(ID.rmSearch, '🗑️ Remove search'), btn(ID.weights, 'Score weights'), btn(ID.settings, 'Settings')),
  new ActionRowBuilder().addComponents(
    btn(ID.mute, profile && profile.mute ? '🔔 Unmute pings' : '🔕 Mute pings'), btn(ID.key, 'API key'),
    btn(ID.reset, 'Reset score'), btn(ID.stop, 'Stop & close', ButtonStyle.Danger)),
];

const NUM = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];

/** Short name of a search: its items or its category. */
function searchLabel(search, cat) {
  const sc = search.scope || {};
  if (sc.kind === 'category') return `Category **${sc.type}**`;
  const names = (sc.ids || []).map((id) => (cat ? catalogue.nameOf(cat, id) : `#${id}`));
  const text = names.join(', ');
  return text.length > 70 ? `${text.slice(0, 67)}…` : text || '—';
}

async function searchesText(s, profile, key) {
  if (!profile.searches.length) return '_none yet — press **➕ Items** or **➕ Category**_';
  const cat = await catalogue.load(key).catch(() => null);
  return profile.searches.map((x, n) => {
    const a = (s.alloc || []).find((y) => y.id === x.id);
    const share = a ? ` — **${a.scanned}** item${a.scanned === 1 ? '' : 's'}${a.scanned < a.wanted ? ` of ${a.wanted} ⚠️` : ''}` : '';
    return `${NUM[n] || `${n + 1}.`} ${searchLabel(x, cat)}${share}`;
  }).join('\n');
}

const machinesText = (s) => {
  const m = s.machines;
  if (!m) return '—';
  const how = [m.included ? '💎 1 Prime' : null, m.purchased ? `🖥️ ${m.purchased} bought` : null].filter(Boolean).join(' + ');
  return `**${m.total}** (${how || '—'}) · up to **${m.items} items** / **${m.rpm} requests/min**`;
};

async function panelEmbed(s, profile) {
  const key = profiles.keyOf(profile);
  const w = Object.entries(profile.buy).filter(([, v]) => Number(v.w) > 0).map(([k, v]) => `${k} ${v.w}`).join(' · ');
  const st = profile.settings;
  return new EmbedBuilder().setColor(s.paused ? 0xe74c3c : 0x2ecc71).setTitle('🔎 Your personal scan')
    .setDescription([
      `**Machines:** ${machinesText(s)}`,
      `**Searches (${profile.searches.length}/${L.MAX_SEARCHES}):**\n${await searchesText(s, profile, key)}`,
      `**Status:** ${s.status}${s.lastCycleAt ? ` · last check <t:${Math.floor(s.lastCycleAt / 1000)}:R>` : ''}`,
      `**Live deals:** ${Object.keys(s.deals).length}/${L.DEALS_PER_MACHINE * Math.max(1, (s.machines && s.machines.total) || 1)} · **Every:** ${L.INTERVAL_S}s · **Pings:** ${profile.mute ? 'muted' : 'on'}`,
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
  const sig = [s.status, s.paused, Object.keys(s.deals).length, JSON.stringify([profile.searches, profile.buy, profile.settings, profile.mute, s.machines && s.machines.total, s.alloc]), Math.floor(sessions.idleEndsAt(s) / 60000)].join('|');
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

const itemsModal = (profile) => new ModalBuilder().setCustomId(ID.itemsModal).setTitle('New search: items')
  .addComponents(input('items', 'Item names or IDs, separated by commas', '', { style: TextInputStyle.Paragraph, placeholder: 'Xanax, Dahlia, 206', max: 1000 }));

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

const removeSelect = (profile, cat) => new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(ID.rmSel)
  .setPlaceholder('Pick the search to remove').addOptions(profile.searches.map((x, n) => ({
    label: `${n + 1}. ${searchLabel(x, cat).replace(/\*\*/g, '')}`.slice(0, 100), value: x.id }))));

const stopConfirm = () => new ActionRowBuilder().addComponents(btn(ID.stopYes, 'Yes, close it', ButtonStyle.Danger));
const keyButton = () => new ActionRowBuilder().addComponents(btn(ID.openKey, '🔑 Enter API key', ButtonStyle.Primary));

module.exports = { ID, CRITERIA, refresh, panelMessage, keyModal, itemsModal, settingsModal, weightsSelect, weightModal, categorySelect, removeSelect, searchLabel, stopConfirm, keyButton };
