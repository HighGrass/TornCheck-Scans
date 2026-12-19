// "View chart" view: detailed emoji chart + statistics, with period and price buttons.
// Same output as the main bot's chartView.js; the history comes from market_snapshots (read-only).
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const mainData = require('./mainData');
const { PRICES, renderMax, fmtDay } = require('./lib/chart');
const { money, sg, row, block } = require('./lib/detail');

const CHART_ID = 'scan:chart:';
const PERIODS = [3, 7, 14, 30];
const DEFAULT_DAYS = 7;
const PRICE_CODES = { l: 'lowestPrice', m: 'medianPrice', a: 'averagePrice' };
const PRICE_BUTTONS = { l: 'Lowest', m: 'Median', a: 'Torn avg' };
const W = 34;

/** "<itemId>" (button on the deal message) or "<itemId>:<days>:<code>:<row>" (buttons of this view). */
function parseChartId(s) {
  const [itemId, d, p] = s.split(':');
  const days = PERIODS.includes(Number(d)) ? Number(d) : DEFAULT_DAYS;
  return { itemId, days, price: PRICE_CODES[p] ? p : 'l', inPlace: d !== undefined };
}

function controls(itemId, days, price, maxDays = 30) {
  const id = (d, p, r) => `${CHART_ID}${itemId}:${d}:${p}:${r}`;
  const style = (on) => (on ? ButtonStyle.Primary : ButtonStyle.Secondary);
  return [
    new ActionRowBuilder().addComponents(PERIODS.filter((d) => d <= maxDays).map((d) =>
      new ButtonBuilder().setCustomId(id(d, price, 'd')).setLabel(`${d}d`).setStyle(style(d === days)))),
    new ActionRowBuilder().addComponents(Object.entries(PRICE_BUTTONS).map(([c, label]) =>
      new ButtonBuilder().setCustomId(id(days, c, 'p')).setLabel(label).setStyle(style(c === price)))),
  ];
}

const statBlock = (s, fmt = money) => block([
  row('Now', fmt(s.now), W),
  row('Min', `${fmt(s.min)} · ${fmtDay(s.minAt)}`, W),
  row('Max', `${fmt(s.max)} · ${fmtDay(s.maxAt)}`, W),
  row('Average', fmt(s.avg), W),
  row('Change', sg(s.change), W),
]);

/** r = the deal's current offer { it, o, score } or null. Returns { content, embeds, components } for editReply. */
async function buildChartView(itemId, days, priceCode, maxDays = 30, r = null) {
  const id = Number(itemId);
  const price = PRICE_CODES[priceCode];
  const rows = await mainData.history(id, new Date(Date.now() - days * 86400000));
  const name = (r && r.it.name) || (rows[0] && rows[0].itemName) || `Item #${id}`;
  const components = controls(itemId, days, priceCode, maxDays);
  const embed = new EmbedBuilder().setTitle(`📈 ${name}`).setFooter({ text: `Item #${id} · times in UTC` });
  const out = renderMax(rows, { days, price });

  if (!out) {
    embed.setColor(0x95a5a6).setDescription(`No history for the last ${days} days yet.\nA data point is saved every few hours.`);
    return { content: '', embeds: [embed], components };
  }

  embed.setColor(out.change > 0.5 ? 0x2ecc71 : out.change < -0.5 ? 0xe74c3c : 0xf1c40f)
    .setDescription([out.header, out.chart, out.stock].filter(Boolean).join('\n\n'))
    .setFooter({ text: `Item #${id} · ${out.samples} data points · times in UTC` });

  for (const [k, label] of Object.entries(PRICES)) {
    if (out.stats[k]) embed.addFields({ name: label.toUpperCase() + (k === price ? ' (chart)' : ''), value: statBlock(out.stats[k]) });
  }
  if (out.stats.totalQuantity) embed.addFields({ name: 'STOCK (units)', value: statBlock(out.stats.totalQuantity, (n) => Math.round(n).toLocaleString('en-US')) });

  const lowest = out.stats.lowestPrice;
  if (r && lowest) {
    const diff = (r.o.price / lowest.now - 1) * 100;
    embed.addFields({ name: 'THIS OFFER', value: block([
      row('Offer price/unit', money(r.o.price), W),
      row('Lowest now', money(lowest.now), W),
      row('Offer vs lowest', sg(diff), W),
      row('Position in range', `${Math.round(((r.o.price - lowest.min) / Math.max(1, lowest.max - lowest.min)) * 100)}%`, W),
    ]) });
  }
  return { content: '', embeds: [embed], components };
}

module.exports = { buildChartView, parseChartId, CHART_ID, PERIODS };
