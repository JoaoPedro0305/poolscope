# PoolScope

Liquidity survival and decay intelligence for Solana pools, built on the CoinGecko on-chain API.
Built for the **Long Tail** hackathon (CoinGecko API × Superteam), Analytics, Data & Media track.

**Live app: https://poolscope-eosin.vercel.app** (data refreshed every 10 minutes)

> Work in progress (build window: Dec 1–15, 2026). The full README (setup, "How CoinGecko API is used",
> "How Solana is used", screenshots) will be completed before submission.

## What it measures

PoolScope follows newly created Solana pools from their first observation and records how their
**verifiable liquidity** evolves: the quote-asset side of the pool (SOL, USDC or USDT), read with
`include_composition`. `reserve_in_usd` alone is not used as an entry criterion because it values the
base token at the pool's own price, so a pool with almost no real money can report millions in liquidity.

Pool states are kept separate on purpose: a pool missing from an API response is not counted as dead,
and a launchpad curve that graduates is counted as migrated, not dead.

## Current status

- CoinGecko client with rate limiting, retries, caching and request de-duplication (`src/lib/coingecko`)
- Postgres schema (`db/migrations`)
- Scheduled collector (`src/collector`, `.github/workflows/collect.yml`)
- Technical plan and decisions: [`docs/PLANO-TECNICO.md`](docs/PLANO-TECNICO.md) (Portuguese)

## Running locally

```bash
npm install
cp .env.example .env.local   # fill in COINGECKO_API_KEY and DATABASE_URL
npm test
npm run collect
```

Data provided by [CoinGecko](https://www.coingecko.com/en/api).
