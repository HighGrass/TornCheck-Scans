// "See more" and "View chart" buttons under every deal message (same as the main bot's Top/Trends proposals).
// The deal's latest offer { it, o, score } is kept in the session (s.deals[itemId].r), so the detail uses the user's own score settings.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const profiles = require('./profiles');
const mainData = require('./mainData');
const { buildDetail } = require('./lib/detail');
const { render } = require('./lib/chart');
const { buildChartView, parseChartId, CHART_ID } = require('./chartView');

const EPH = MessageFlags.Ephemeral;
const MORE_ID = 'scan:more:';
const GONE = 'This deal is no longer available (the offer disappeared).';

const moreRow = (itemId) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`${MORE_ID}${itemId}`).setLabel('See more').setStyle(ButtonStyle.Secondary),
  new ButtonBuilder().setCustomId(`${CHART_ID}${itemId}`).setLabel('View chart').setStyle(ButtonStyle.Secondary));

/** Adds a compact 7-day chart to the detail embed if it fits Discord's 6000-character limit. */
async function addChart(embed, itemId) {
  try {
    const rows = await mainData.history(itemId, new Date(Date.now() - 7 * 86400000));
    const chart = render(rows, { shape: 'compact', days: 7, price: 'lowestPrice' });
    const e = embed.data;
    const size = [e.title, e.description, e.footer && e.footer.text, ...(e.fields || []).flatMap((f) => [f.name, f.value])]
      .reduce((n, t) => n + (t ? t.length : 0), 0);
    if (chart && chart.length <= 1024 && size + chart.length < 5900) embed.addFields({ name: 'CHART', value: chart });
  } catch (e) { console.error('[chart]', e.message); }   // a chart never blocks the detail
  return embed;
}

async function onMore(i, s) {
  await i.deferReply({ flags: EPH });
  const deal = s.deals[i.customId.slice(MORE_ID.length)];
  if (!deal || !deal.r) return i.editReply(GONE);
  const p = await profiles.get(s.discordId);
  return i.editReply({ embeds: [await addChart(buildDetail(deal.r, { buy: p.buy, settings: p.settings }), deal.r.it.id)] });
}

/** From the deal message: opens a private reply. The buttons of that reply edit it in place. */
async function onChart(i, s) {
  const { itemId, days, price, inPlace } = parseChartId(i.customId.slice(CHART_ID.length));
  if (inPlace) await i.deferUpdate(); else await i.deferReply({ flags: EPH });
  const deal = s.deals[String(itemId)];
  return i.editReply(await buildChartView(itemId, days, price, 30, deal && deal.r));   // Prime only: up to 30 days
}

module.exports = { MORE_ID, CHART_ID, moreRow, onMore, onChart };
