// Every limit in one place. Raise them after measuring RAM on Discloud.
module.exports = {
  REQ_PER_MACHINE: 10,         // Torn requests per minute that ONE Scan Machine gives
  ITEMS_PER_MACHINE: 10,       // items checked per cycle per machine (<= REQ_PER_MACHINE live confirmations per minute)
  MAX_MACHINES: 5,             // per user (the Prime one counts)
  MAX_SEARCHES: 5,             // parallel searches per user (they share the machines' power)
  MAX_ITEMS_PER_SEARCH: 50,    // items a single search can hold (= 5 machines)
  INTERVAL_S: 60,              // seconds between scan cycles
  MAX_SESSIONS: 5,             // simultaneous sessions (target later: 20)
  DEALS_PER_MACHINE: 10,       // live deal messages per channel = this x machines
  RESULTS_MAX_OFFERS: 25,      // offers written for the userscript
  IDLE_MS: 60 * 60 * 1000,     // channel closes after 1 h without use
  WARN_MS: 50 * 60 * 1000,     // warning at 50 min
  NEW_MAX_MS: 60 * 1000,       // new deal: data at most 1 min old (else re-fetched with the user's key)
  SHOWN_MAX_MS: 5 * 60 * 1000, // published deal: re-checked every 5 min
  BAZAAR_MAX_MS: 10 * 60 * 1000, // bazaar offers can't be confirmed with the Torn key: only used if the DB data is this fresh
  TORN_RPM: 60,                // requests/min per user key (Torn allows 100)
  PRIME_CHECK_MS: 60 * 1000,   // machines / plan re-check interval
  METRICS_TTL_MS: 30 * 60 * 1000,
  CATALOGUE_TTL_MS: 24 * 3600 * 1000,
};
