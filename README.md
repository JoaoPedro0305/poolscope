# PoolScope

Liquidity survival and decay for new Solana pools, measured from the moment each pool appears.
Built for the **Long Tail** hackathon (CoinGecko API × Superteam), Analytics, Data & Media track.

**Live app: https://poolscope-eosin.vercel.app** (new readings every 10 minutes)

![Overview](docs/screenshots/overview.png)

## The problem

Every day thousands of pools open on Solana. Dashboards list them, rank them by volume and show a
liquidity number, but that number (`reserve_in_usd`) values the pool's own token at the pool's own
price. A token with no outside market can report millions. On our first collection day we found
pools reporting $167k of liquidity with $1.4k of actual SOL in them, and concentrated-liquidity pools
reporting up to $73 billion against exactly 15,000 USDC.

The question a trader or researcher actually has is simpler: if a new pool opens with real money,
how long does that money stay? Answering it needs a history of every pool from its first minute, and
public listings quietly drop pools once they die (measured below), so it cannot be rebuilt after the fact.

## What PoolScope found

Snapshot of December 2, 2026, 21:30 UTC (the live app updates these numbers):

- 1,344 new AMM pools opened with at least **$12.5k of real quote-side liquidity** (SOL, USDC or USDT).
- 1,092 of them are already drained. In **1,029 the liquidity provider withdrew the money** (on-chain
  `remove` events); 59 were sold down and 4 could not be attributed.
- Median time from pool creation to that withdrawal: **35 minutes on PumpSwap** and **9 minutes on
  Meteora DAMM v2**.
- **It is a small group doing it.** Those 1,029 pulls came from 431 wallets, and **38 of them account
  for half**. One wallet pulled 42 pools in a day and a half, relaunching the same token name every
  half hour.
- **The puller is the token's own developer** in 755 of the 758 pulls where both are known (CoinGecko
  token info `developer_address`), which is visible the moment a pool appears.
- **That history predicts the next pull.** For pools whose developer had already pulled liquidity
  before launch, only **16%** still had their liquidity one hour after creation and **2%** after six
  hours. For developers with no earlier pull on record: **42%** and **22%** (Kaplan–Meier with delayed
  entry, 95% intervals in the app).

Every pull on the site links to its transaction on Solscan, so each number can be checked by hand.

## What you can do with it

- **Check a pool before buying into it.** A pool page warns when the token's developer has pulled
  liquidity from earlier pools, and shows verifiable liquidity, drain cause and token signals.
- **Share the check.** Every pool link has a preview card, and `/api/actions/pool/<address>` is a
  Solana Action, so the same link renders as a Blink in Blink-aware clients.
- **Watch live launches.** `/live` lists active pools whose developer already pulled liquidity
  from an earlier pool, newest first, with how the developer's earlier pools ended.
- **Check your own wallet.** `/wallet` reads a Solana wallet's tokens (paste an address or connect
  Phantom, which only shares the public address) and flags each token whose developer pulled before
  or whose pool is already drained.
- **Follow the serial pullers.** `/pullers` ranks the wallets behind repeated pulls, with the pools
  each one launched.

## How it works

```
Supabase pg_cron (every 10 min)
      │ workflow_dispatch
      ▼
GitHub Actions ── collector (Node/TypeScript) ──► CoinGecko on-chain API
                         │
                         ▼
              Supabase Postgres ── refresh_pool_metrics() / refresh_drain_metrics()
                         │            (per-pool metrics computed inside the database)
                         ▼
              Next.js on Vercel (read-only database role)
```

1. **Discovery.** Each run asks the megafilter for new AMM pools, re-reads the candidates with
   `include_composition=true` and admits a pool only if its quote side is SOL/USDC/USDT, holds at least
   $12.5k and is at least 20% of the reported reserve. Rejections are counted per reason. The USD
   value of the quote side is computed as balance × quote price: the API's own
   `quote_token_liquidity_usd` disagreed with the balance in 3.9% of readings, once reporting
   $500 million for a pool holding 0.06 USDC.
2. **Readings.** Admitted pools are read in batches of 50: hourly while younger than 48 hours, then
   every 3 hours, then every 12 hours once residual. After 7 days one reading per day is kept.
3. **Drain attribution.** When a pool's quote side halves between two readings, the collector fetches
   its liquidity events and labels the drain as a provider removal or a sell-off.
4. **Metrics.** Change, retention, decay, volume/liquidity and survival states are computed in SQL
   after every run, with the same rules as the TypeScript engine in `src/lib/analytics`.
5. **Site.** Pages read one row per pool, so no bulk history leaves the database on a page view.

### Methodology in one paragraph

Liquidity means the quote-side balance in units, so a move in the SOL price never reads as liquidity
leaving. A pool's state at a moment (active, dormant, drained, migrated, unavailable, unknown) comes
from the closest reading within a tolerance; a pool missing from one API response is never counted as
dead. Survival rates exclude unknown, not-yet-reached and migrated pools from the denominator and carry
a Wilson interval. Time to a liquidity pull uses Kaplan–Meier with delayed entry, so a pool only counts
from the moment we first saw it. Full rules, thresholds and limitations:
[in the app](https://poolscope-eosin.vercel.app/docs) and in [`docs/METODOLOGIA.md`](docs/METODOLOGIA.md).

### Why there is no backfill

Cohorts from October and November would have been convenient. We measured why they would mislead: for
a 2-hour creation window the megafilter lists 274 PumpSwap pools when the window is 6 hours old and
10 when it is 30 days old, with the median reserve rising from $0 to $1,647. Dead pools stop being
listed, so a cohort rebuilt later shows mostly survivors. Every rate on PoolScope comes from pools
recorded when they appeared, starting December 1, 2026. The 30-day rate for that first cohort exists
from December 31 and is shown as pending until then.

## How the CoinGecko API is used

All pool data comes from the CoinGecko on-chain (GeckoTerminal) API with an Analyst key, through one
server-side client (`src/lib/coingecko`) that caps requests at 400/minute, retries 408/429/5xx with
backoff, caches, de-duplicates in-flight requests and logs every call to the database.

| Endpoint | Used for |
|---|---|
| `GET /onchain/pools/megafilter` | Discovering new pools by DEX and age; sampling launchpad curves |
| `GET /onchain/networks/solana/pools/multi/{addresses}` | Batch readings (50 per call) with `include_composition=true` and token metadata |
| `GET /onchain/networks/solana/pools/{address}` | Confirming a pool is gone (404) before calling it unavailable |
| `GET /onchain/networks/solana/pools/{address}/liquidity_events` | Attributing drains to provider withdrawals or sell-offs, and identifying the wallet that pulled |
| `GET /onchain/networks/solana/tokens/{address}/info` | Token developer (`developer_address`), holders, mint/freeze authority; the basis of the early warning |
| `GET /onchain/wallets/{address}/balances?networks=solana` | Check a Wallet: the tokens a Solana wallet holds, cross-checked against PoolScope's records (cached 5 min, nothing stored) |

Endpoint behaviour we relied on was measured, not assumed; the probe scripts are in `scripts/`
(`probe.ts`, `probe2.ts`, `probe-backfill.mts`, `probe-events-depth.mts`, `probe-megafilter-timing.mts`).
Results are recorded in [`docs/PLANO-TECNICO.md`](docs/PLANO-TECNICO.md).

## How Solana is used

PoolScope is built entirely on Solana on-chain data: Solana DEX pools (PumpSwap, Meteora, Raydium,
Orca and others), their token reserves, trades counts, the liquidity add/remove transactions behind
each drain, and the wallets that sent them. Pool pages link every pool to GeckoTerminal and Solscan,
every liquidity event to its Solana transaction, and every serial puller to its Solscan account.

Each pool is also exposed as a **Solana Action** (`/api/actions/pool/<address>`, spec 2.4, with
`actions.json` mapping `/pools/*` to it). In a Blink-aware client the pool link becomes a Blink showing
the pool's card and early warning, with buttons to open the full analysis or check another pool
address. The Action signs nothing; it routes people to the evidence.

## Screenshots

| | |
|---|---|
| ![Survival analysis](docs/screenshots/survival.png) | ![A drained pool](docs/screenshots/pool-drained.png) |
| Cohorts by creation day, with pending horizons shown as pending | A pool drained by its provider, with the remove events behind it |

![Explore pools](docs/screenshots/explore.png)

## Run it locally

Requirements: Node 22, a Postgres database (Supabase free tier works) and a CoinGecko API key with
on-chain access (Analyst or above for `megafilter` and `liquidity_events`).

```bash
git clone https://github.com/JoaoPedro0305/poolscope.git
cd poolscope
npm install
cp .env.example .env.local      # fill in COINGECKO_API_KEY and DATABASE_URL
```

Apply the SQL files in `db/migrations/` in order (Supabase SQL editor or `psql`). `0007_scheduler.sql`
needs the `pg_cron` and `pg_net` extensions and a GitHub token in Supabase Vault named
`github_dispatch_token`; skip it if you schedule the collector another way.

```bash
npm test                 # 85 unit tests (analytics engine, client, normalization, collection rules)
npm run collect          # one collection run; add --lookback-hours=24 the first time
npm run dev              # http://localhost:3000
```

For the published site, create the read-only role from `0010_web_readonly_role.sql`, set its password,
and give the site a `DATABASE_URL` that uses that role. `npx tsx scripts/check-web-role.ts` confirms it
can read and cannot write.

## Project structure

```
src/lib/coingecko/   API client and endpoint helpers
src/lib/analytics/   metrics, survival states, Kaplan–Meier, labels (pure functions + tests)
src/collector/       discovery, readings, drain attribution, token info, entry rules
src/app/             Next.js pages: overview, explore, pool, rankings, survival, pullers, compare, docs
src/app/api/         Solana Action (Blink) and share-card image routes
video/               demo video build (narration, cards, frame renderer)
db/migrations/       schema, metric functions, scheduler, read-only role
docs/                technical plan, methodology, screenshots
```

## Limitations

- 30-day survival for the first cohort only exists from December 31, 2026.
- The $12.5k entry floor selects pools that opened with real money; results do not describe smaller pools.
- Readings are hourly at best, so a pool can be drained and refilled between two readings.
- Liquidity events are not available for every DEX; there the cause of a drain stays undetermined.
- The 24h volume shown is what the API reports, wash trading included.

## Attribution

Pool and token data provided by [CoinGecko](https://www.coingecko.com/en/api) (GeckoTerminal on-chain
API). PoolScope reports measurements, not investment advice; no indicator says a pool is safe or a
token is legitimate.

Built from December 1, 2026, for the Long Tail hackathon.
