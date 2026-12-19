// Every limit in one place. Raise them after measuring RAM on Discloud.
module.exports = {
  MAX_ITEMS: 10,               // items per profile (a category is capped to this many)
  INTERVAL_S: 60,              // seconds between scan cycles
  MAX_SESSIONS: 5,             // simultaneous sessions (target later: 20)
  MAX_DEALS: 10,               // live deal messages per channel
  RESULTS_MAX_OFFERS: 25,      // offers written for the userscript
  IDLE_MS: 60 * 60 * 1000,     // channel closes after 1 h without use
  WARN_MS: 50 * 60 * 1000,     // warning at 50 min
  NEW_MAX_MS: 60 * 1000,       // new deal: data at most 1 min old (else re-fetched with the user's key)
  SHOWN_MAX_MS: 5 * 60 * 1000, // published deal: re-checked every 5 min
  BAZAAR_MAX_MS: 10 * 60 * 1000, // bazaar offers can't be confirmed with the Torn key: only used if the DB data is this fresh
  TORN_RPM: 60,                // requests/min per user key (Torn allows 100)
  PRIME_CHECK_MS: 60 * 1000,   // plan re-check interval
  METRICS_TTL_MS: 30 * 60 * 1000,
  CATALOGUE_TTL_MS: 24 * 3600 * 1000,
};
