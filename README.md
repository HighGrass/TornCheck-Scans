# Torn Scan Bot

Separate Discord bot (own token, own Discloud account) with one feature: a **personal scan loop for Prime members**.

`/scan` creates a **private channel** just for the player. They enter **their own Torn API key**, choose **items or a category**
and tune **their own score weights**. Deals are posted in the channel with a `<@user>` mention, and the same results show up in the
userscript under **My scan**. The channel closes after **1 hour without use** and its temporary data is deleted.

## How it works

- **Candidates** come from the main bot's database (read-only): Item Market + bazaar listings and history metrics.
- Only items that pass the user's minimum score are **confirmed live with the user's own Torn key** (`/v2/market/{id}/itemmarket`),
  one request per item at most, spaced at 60/min per key (Torn allows 100).
- **Bazaar offers** cannot be confirmed with the Torn key, so they are only used when the main bot's bazaar data is ≤ 10 min old
  (`BAZAAR_MAX_MS` in `src/limits.js`).
- **Messages** follow the main bot's `deals.js`: one message per item, edited while the offer exists, deleted when it disappears.
  Only a **new** deal pings (an item that leaves and returns counts as new). A **Mute pings** button is in the panel.
- **Score** is the main bot's pure weighted average (`src/lib/score.js`, copied unchanged), run with the user's own `buy` + `settings`.
- `trend7` / `stability` are computed from `market_snapshots` (the main bot keeps them in a local file that this bot cannot read).
- **One global loop**, sessions run one at a time: low RAM, ordered requests.
- Results are written to `scan_results` (own DB, `_id = tornId`, ≤ 25 offers, only when changed) for `GET /api/scan`.
  A TTL index removes the document if the bot crashes.

## Lifecycle

| Event | What happens |
| --- | --- |
| `/scan` | Checks Prime, `/link`, free slot, key → creates `#scan-<name>` in `CATEGORY_ID` (visible to the user, the bot, `STAFF_ROLE_ID`). |
| Any button/menu/modal/command by the owner | Resets the 1 h idle timer. Bot messages do **not** count. |
| 50 min idle | Warning with a mention. |
| 60 min idle | Loop stops, channel deleted, session + results deleted. **Profile is kept.** |
| Prime ends | Re-checked every minute; session closes and the channel is deleted. |
| Torn rejects the key | Loop pauses and `<@user>` is told in the channel. **API key** button resumes it. |
| Bot restart | All bot-made channels (topic `torn-scan:<id>`) and stale docs are deleted. Users run `/scan` again. |

## Commands

`/scan [action]` — `open` (default), `status`, `stop`, `remove-key`. Everything else (items, category, weights, settings,
mute, API key) is done with the **panel buttons** in the private channel.

The key is typed in an **ephemeral modal** (never in a channel message), validated with `/v2/user/basic`, must belong to the Torn ID
linked with `/link`, and is stored **AES-256-GCM encrypted** (`ENCRYPTION_KEY`). It is decrypted in memory only when used.

## Setup

1. `cp .env.example .env` and fill it in. Generate `ENCRYPTION_KEY` and **back it up** (losing it invalidates all stored keys).
2. Discord: invite with **Manage Channels, View Channel, Send Messages, Embed Links, Manage Messages, Read Message History**
   (no Administrator). Create a **dedicated category** and put its ID in `CATEGORY_ID`. Only channels whose topic starts with
   `torn-scan:` are ever deleted.
3. MongoDB Atlas:
   - **own DB** (`MONGODB_DB`): a read/write user.
   - **main bot DB** (`MAIN_MONGODB_DB`, `torn_market` by default): a **read-only** user, only for
     `market_latest`, `market_snapshots`, `subscriptions`, `balance_profiles`.
   - for the API: a second **read-only** user on the own DB, only `scan_results` (see `TornCheckAPI-patch`).
4. `npm install`, `npm run register` (registers `/scan` in the guild), `npm start`.
5. Discloud: `discloud.config` is included (100 MB). Zip without `node_modules` and `.env` (set the variables in Discloud).

## Limits (testing phase)

All in `src/limits.js`: 10 items, 60 s interval, 5 sessions, 10 live deals, 1 h idle. After measuring the `[mem]` log line
(printed every 5 min) with 5 sessions, raise `MAX_SESSIONS` to 10 and then 20.

## Things to check when you first run it

- **`/v2/torn/items` response shape**: `catalogue.js` accepts both the v2 shape (`items[]` with `type`, `value.market_price`,
  `is_tradable`) and the v1 shape, but it was written from memory and **not run against Torn**. If categories come out empty, look at `[scan] catalogue:` in the log.
- **Key access level**: a Limited/Public key should be enough for `user/basic` and the item market. Not verified. Torn error 16 is treated as "bad key".
- **Data freshness**: an item only shows if the main collector has data ≤ `MAX_AGE_MIN` old for it.
- If the main bot's DB or collection names change, the plan check and the candidates break.
- Everything was tested with mocks only (score + message sync + results). Nothing was run against real Discord, Torn or MongoDB.
