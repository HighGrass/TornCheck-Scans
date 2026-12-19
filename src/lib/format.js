// Text helpers copied from the main bot (detail.js / topBoard.js) so messages look identical.
const { EmbedBuilder } = require('discord.js');
const { prices } = require('./pricing');

const money = (n) => (n == null ? '—' : '$' + Math.round(n).toLocaleString('en-US'));
const signed = (n) => (n == null ? '—' : (n < 0 ? '-' : '+') + money(Math.abs(n)));
const sg = (n, d = 1) => (n == null ? '—' : (n > 0 ? '+' : '') + n.toFixed(d) + '%');
const bar = (v, size = 10) => {
  const n = Math.round(Math.max(0, Math.min(100, v)) / 100 * size);
  return '▰'.repeat(n) + '▱'.repeat(size - n);
};
const color = (score) => (score >= 70 ? 0x2ecc71 : score >= 45 ? 0xf1c40f : 0xe74c3c);
const gapText = (o) => (o.gapPct == null ? '—' : (o.gapMin ? '≥' : '') + o.gapPct.toFixed(1) + '%');
const wallText = (o) => (o.wallPct == null ? '—' : o.wallPct.toFixed(0) + '%');
const row = (label, value, width = 40) => label + ' '.repeat(Math.max(1, width - label.length - String(value).length)) + value;
const block = (lines) => '```\n' + lines.join('\n') + '\n```';
const avgText = (avg, have) => (avg != null ? money(avg) : have > 0 ? `— (${have} offer${have === 1 ? '' : 's'})` : '—');

function unitProfit(o) {
  if (o.refAvg == null || o.unitNet == null) return null;
  return { source: o.refSource, avg: o.refAvg, diff: o.unitNet, pct: o.roiPct, mode: o.refMode, capped: o.refCapped };
}
const refLabel = (u) => (!u ? 'Resale price' : u.source === 'Torn' ? 'Torn average (ref)' : `Lowest (${u.source})`);
const unitText = (u) => (u ? `${signed(u.diff)} (${sg(u.pct)})` : '—');
const arrow = (u) => (!u ? '' : u.diff > 0 ? '▲ ' : u.diff < 0 ? '▼ ' : '= ');

/** r = { it, o, score } */
function proposalBlock(r, width = 40) {
  const line = (l, v) => row(l, v, width);
  const { it, o } = r, p = prices(it, o), u = unitProfit(o);
  return `**${it.name}**` + (o.link ? `  ·  [open](${o.link})` : '') + '\n' + block([
    `/${bar(r.score)} ${r.score.toFixed(0)}/100`,
    `Buy ${o.qty}x (${o.source})`,
    line('Offer price/unit', money(o.price)),
    line('Total price', money(o.investment)),
    '',
    line('Market avg', avgText(p.marketAvg, p.marketHave)),
    line('Bazaar avg', avgText(p.bazaarAvg, p.bazaarHave)),
    line('Torn average', money(it.avg)),
    line(refLabel(u), money(u && u.avg)),
    '',
    line(`${arrow(u)}Profit/unit`, unitText(u)),
    line('Net profit', `${signed(o.net)} (${sg(o.roiPct)})`),
    '',
    line('Gap', gapText(o)),
    line('Walls', wallText(o) + (o.aboveWall ? ' !' : '')),
  ]);
}

/** Notification text. `userId` null = pings muted. Only that user can be mentioned. */
const headline = (userId, r) => ({
  content: `${userId ? `<@${userId}> ` : ''}**Score ${r.score.toFixed(0)}/100** · ${r.it.name} · Net ${signed(r.o.net)}`,
  allowedMentions: userId ? { users: [userId], parse: [] } : { parse: [] },
});

const embedFor = (r, text, checkedAt) => new EmbedBuilder()
  .setColor(color(r.score)).setDescription(text)
  .setFooter({ text: `Item #${r.it.id} · checked` }).setTimestamp(checkedAt);

module.exports = { money, signed, sg, bar, color, proposalBlock, headline, embedFor };
