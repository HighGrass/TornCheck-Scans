// Default score settings = the main bot's CURRENT /score configuration (score-config.json of TORN-CHECK).
// New scan profiles start from these values; each user can then change their own in the panel.
// i = ideal value, w = weight (0 = criterion ignored)
const DEFAULT_BUY = {
  stab:  { i: 100,     w: 2 },  // stability % that gives full points
  roi:   { i: 15,      w: 10 }, // % profit over the price
  prof:  { i: 500000,  w: 8 },  // $ total profit over the average
  qty:   { i: 50,      w: 7 },  // units in the lot
  inv:   { i: 5000000, w: 0 },  // $ ideal investment (closer = better)
  net:   { i: 1000000, w: 8 },  // $ net profit after fee
  gap:   { i: 20,      w: 5 },  // % rise to the next offer (higher = better)
  wall:  { i: 30,      w: 6 },  // max % of stock stacked near the price
  trend: { i: 10,      w: 4 },  // uses trendUp / trendDown in settings
  fresh: { i: 30,      w: 3 },  // max age in minutes
  src:   { i: 100,     w: 0 },  // score of a Bazaar offer (Market = 100)
};

const DEFAULT_SETTINGS = {
  fee: 0,            // % resale fee
  trendUp: 5,        // weekly % that gives 100
  trendDown: 2,      // negative weekly % that gives 0
  topN: 15,          // number of proposals in the channel
  minShowScore: 30,  // minimum score to show
};

module.exports = { DEFAULT_BUY, DEFAULT_SETTINGS };
