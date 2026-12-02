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

How long does real liquidity last in a new Solana pool? PoolScope follows each pool from its first minute and shows who pulls it.

## Short description (até ~280 caracteres)

PoolScope tracks new Solana pools that open with at least $12.5k of real SOL/USDC/USDT and keeps reading them every 10 minutes. 94% of the drained ones were emptied by their own liquidity provider, a median of 35 minutes after launch on PumpSwap.

## Full description

Dashboards show a liquidity number for every new pool, but `reserve_in_usd` values the pool's own
token at the pool's own price, so a pool holding $15k of USDC can report $73 billion. PoolScope
measures only the quote side (SOL, USDC or USDT), computed from the pool's real balance, and follows
each qualifying pool from the moment it appears.

Since December 1 it has followed 1,051 such pools. 803 are already drained, and in 753 of them the
on-chain liquidity events show the provider withdrew the money; the rest were sold down. The median
time from launch to that withdrawal is 35 minutes on PumpSwap and 9 minutes on Meteora DAMM v2. A
Kaplan-Meier estimate with delayed entry puts the share of pools not yet pulled at 18% one hour after
creation.

The method is published in the app. A pool missing from one API response is never counted as dead,
pools seen late are not treated as fresh, and we do not rebuild old cohorts from listings, because
we measured that listings drop dead pools (274 pools in a 6-hour-old window against 10 in a
30-day-old one). Every pull links to its Solana transaction.

(Numbers as of December 2, 2026; the live app updates them every 10 minutes.)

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
  to tell provider withdrawals from sell-offs.

All calls go through one server-side client with rate limiting, retries, caching and request logging.
About 2,000 calls had been used by December 2.

## How Solana is used

Everything PoolScope measures is Solana on-chain data: new pools on PumpSwap, Meteora, Raydium, Orca
and other Solana DEXs, their SOL/USDC/USDT reserves, trade counts, and the liquidity add/remove
transactions behind each drain. Pool pages link to GeckoTerminal and Solscan, and each liquidity
event links to its Solana transaction.

## Tech stack

Next.js 15, React, TypeScript, Tailwind CSS, Recharts · PostgreSQL on Supabase (metrics computed in
SQL, pg_cron scheduler, read-only role for the site) · GitHub Actions collector · Vercel · Vitest
(87 tests).

## Team

Solo builder.

---

## Post no X (build in public, opcional)

A página da track sugere postar o progresso marcando @coingecko_api e @superteam. Rascunho, para você
revisar e postar da sua conta:

> Built PoolScope for the Long Tail hackathon.
>
> It follows every new Solana pool that opens with $12.5k+ of real liquidity. Of 803 that already
> drained, 753 were emptied by their own LP. Median time on PumpSwap: 35 minutes after launch.
>
> Live, open source, built on @coingecko_api for @superteam
> https://poolscope-eosin.vercel.app

Se o vídeo estiver no X, anexe o arquivo ao post em vez do link do YouTube; o X mostra o vídeo
direto na timeline.
