# Submissão: Long Tail, track Analytics, Data & Media

Página: https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data
(botão **Submit Now**, com login na sua conta Superteam Earn). Os textos abaixo estão em inglês para
colar no formulário; os campos exatos só aparecem depois do login, então use o bloco que couber em
cada campo.

## Checklist do que a track exige

| Requisito | Situação |
|---|---|
| Link do app no ar | ok: https://poolscope-eosin.vercel.app |
| Repositório público no GitHub | ok: https://github.com/JoaoPedro0305/poolscope |
| Vídeo de até 3 min, visível para quem tiver o link | **falta subir**: arquivo pronto, 2min08 (`video/out/poolscope-demo.mp4`) |
| README com setup e `.env.example` | ok |
| Seções "How CoinGecko API is used" e "How Solana is used" | ok |
| 2 a 4 screenshots | ok (4) |
| Atribuição à CoinGecko onde os dados aparecem | ok: rodapé e barra lateral de todas as páginas, README, cartão final do vídeo |
| Construído a partir de 1/12 | ok: primeiro commit em 1/12, 22:19 (BRT) |
| Nenhuma chave no repositório | ok: varredura dos arquivos rastreados sem segredos |
| Um projeto, uma track | ok |

Antes de enviar: suba o vídeo (YouTube "Não listado" ou Loom), troque `VIDEO_LINK` abaixo pelo link e
me avise para eu colocar o link também no README.

---

## Project name

PoolScope

## One-liner (até ~140 caracteres)

PoolScope follows every new Solana pool from its first minute and warns you when its developer has pulled liquidity before.

## Short description (até ~280 caracteres)

PoolScope follows every new Solana pool that opens with $12.5k+ of real liquidity. 94% of drained pools were emptied by their own developer, and 38 wallets did half of it. If a token's developer pulled before, PoolScope warns you the minute the pool appears.

## Full description

Dashboards show a liquidity number for every new pool, but `reserve_in_usd` values the pool's own
token at the pool's own price, so a pool holding $15k of USDC can report $73 billion. PoolScope
measures only the quote side (SOL, USDC or USDT), computed from the pool's real balance, and follows
each qualifying pool from the moment it appears.

Since December 1 it has followed 1,344 such pools. 1,092 are already drained, and in 1,029 of them the
on-chain liquidity events show the provider withdrew the money, a median of 35 minutes after launch on
PumpSwap. Those pulls came from 431 wallets; 38 of them account for half. In 755 of 758 cases the
wallet that pulled was the token's own developer, which CoinGecko's token info reports the moment the
pool appears.

That makes the pull predictable. For pools whose developer had already pulled liquidity before
launch, only 16% still had it one hour later and 2% after six hours, against 42% and 22% for
developers with no earlier pull (Kaplan-Meier with delayed entry). Every pool page shows that warning,
every pool link has a share card, and each pool is a Solana Action, so the check travels as a Blink.

The method is published in the app. A pool missing from one API response is never counted as dead,
pools seen late are not treated as fresh, and old cohorts are not rebuilt from listings, because
listings drop dead pools (274 pools in a 6-hour-old window against 10 in a 30-day-old one). Every pull
links to its Solana transaction.

(Numbers as of December 2, 2026, 21:30 UTC; the live app updates them every 10 minutes.)

## Links

- Live app: https://poolscope-eosin.vercel.app
- Repository: https://github.com/JoaoPedro0305/poolscope
- Demo video (2:08): VIDEO_LINK
- Methodology: https://poolscope-eosin.vercel.app/docs

## How the CoinGecko API is used

PoolScope is built on the CoinGecko on-chain (GeckoTerminal) API with an Analyst key. A scheduler
triggers a collector every 10 minutes that:

- discovers new Solana pools with `/onchain/pools/megafilter` (by DEX and pool age);
- reads them 50 at a time with `/onchain/networks/solana/pools/multi/{addresses}` and
  `include_composition=true`, which gives the quote-side balance PoolScope uses as liquidity;
- confirms a pool is gone with the single-pool endpoint (404) before calling it unavailable;
- pulls `/onchain/networks/solana/pools/{address}/liquidity_events` when a pool's liquidity halves,
  to tell provider withdrawals from sell-offs and to identify the wallet that pulled;
- reads `/onchain/networks/solana/tokens/{address}/info` for every tracked token, whose
  `developer_address` is the basis of the early warning.

The app itself calls `/onchain/wallets/{address}/balances?networks=solana` for Check a Wallet: a
user pastes an address or connects Phantom (only the public address is shared), and PoolScope flags
each token whose developer pulled liquidity before or whose pool is already drained. Live Warnings
lists active pools whose developer already pulled from an earlier pool.

All calls go through one server-side client with rate limiting, retries, caching and request logging.
About 3,700 calls had been used by December 2.

## How Solana is used

Everything PoolScope measures is Solana on-chain data: new pools on PumpSwap, Meteora, Raydium, Orca
and other Solana DEXs, their SOL/USDC/USDT reserves, trade counts, the liquidity add/remove
transactions behind each drain, and the wallets that sent them. Pool pages link to GeckoTerminal and
Solscan, each liquidity event to its Solana transaction, and each serial puller to its Solscan account.

Every pool is also a Solana Action (`/api/actions/pool/<address>`, spec 2.4, with `actions.json`
mapping `/pools/*`), so a pool link renders as a Blink with the pool's card, the developer warning,
and buttons to open the analysis or check another pool. The Action signs nothing; it routes people to
the evidence.

## Tech stack

Next.js 15, React, TypeScript, Tailwind CSS, Recharts · PostgreSQL on Supabase (metrics computed in
SQL, pg_cron scheduler, read-only role for the site) · GitHub Actions collector · Vercel · Solana
Actions · Vitest (89 tests).

## Team

Solo builder.

---

## Post no X (build in public, opcional)

A página da track sugere postar o progresso marcando @coingecko_api e @superteam. Rascunho, para você
revisar e postar da sua conta:

> Built PoolScope for the Long Tail hackathon.
>
> It follows every new Solana pool that opens with $12.5k+ of real liquidity. 94% of the drained ones
> were emptied by their own developer, and 38 wallets did half of it.
>
> If the dev pulled before, only 16% of their new pools still had liquidity an hour later.
> PoolScope flags that the minute a pool appears.
>
> Live, open source, built on @coingecko_api for @superteam
> https://poolscope-eosin.vercel.app

Se o vídeo estiver no X, anexe o arquivo ao post em vez do link do YouTube; o X mostra o vídeo
direto na timeline.
