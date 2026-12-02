/**
 * Sondagem para o backfill retroativo:
 * A. O megafilter ainda lista pools antigos e drenados? (viés de sobrevivência)
 *    Compara a contagem de pools pumpswap criados numa janela de 2 h em várias idades.
 * B. liquidity_events: paginação (next_cursor), ordem, profundidade e campos.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { createCoinGeckoClient } from "../src/lib/coingecko/client.ts";

try {
  process.loadEnvFile(".env.local");
} catch {}
mkdirSync("probe-output", { recursive: true });
let calls = 0;
const c = createCoinGeckoClient({ apiKey: process.env.COINGECKO_API_KEY ?? "", onCall: (r) => { if (!r.cached) calls++; } });
const out: Record<string, unknown> = {};

async function windowCount(ageHours: number) {
  // pool_created_hour_min/max: idade do pool em horas
  let total = 0, zeroish = 0, pages = 0;
  const reserves: number[] = [];
  for (let page = 1; page <= 15; page++) {
    const r: any = await c.get("/onchain/pools/megafilter", {
      query: { networks: "solana", dexes: "pumpswap", pool_created_hour_min: ageHours, pool_created_hour_max: ageHours + 2, sort: "pool_created_at_desc", page },
      ttlMs: 0,
    });
    pages = page;
    for (const p of r.data) {
      total++;
      const res = Number(p.attributes.reserve_in_usd);
      reserves.push(res);
      if (!(res >= 100)) zeroish++;
    }
    if (r.data.length < 20) break;
  }
  reserves.sort((a, b) => a - b);
  return { ageHours, total, pagesRead: pages, reserveBelow100: zeroish, medianReserve: Math.round(reserves[Math.floor(reserves.length / 2)] ?? 0) };
}

async function main() {
  out.windows = [];
  for (const age of [6, 24 * 7, 24 * 14, 24 * 30]) (out.windows as unknown[]).push(await windowCount(age));

  // B. liquidity_events de um pool pumpswap de ~30 dias
  const old: any = await c.get("/onchain/pools/megafilter", {
    query: { networks: "solana", dexes: "pumpswap", pool_created_hour_min: 24 * 30, pool_created_hour_max: 24 * 31, sort: "h24_volume_usd_desc", page: 1 },
    ttlMs: 0,
  });
  const target = old.data[0];
  const addr = target.attributes.address;
  const events: any[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const r: any = await c.get(`/onchain/networks/solana/pools/${addr}/liquidity_events`, { query: cursor ? { cursor } : {}, ttlMs: 0 });
    pages++;
    events.push(...r.data);
    cursor = r.meta?.next_cursor ?? null;
    if (pages === 1) writeFileSync("probe-output/liquidity-events-old.json", JSON.stringify(r, null, 2));
  } while (cursor && pages < 10);
  const ts = events.map((e) => e.attributes.block_timestamp).sort();
  const kinds = events.reduce((a: Record<string, number>, e) => ((a[e.attributes.kind] = (a[e.attributes.kind] ?? 0) + 1), a), {});
  out.liquidityEvents = {
    pool: target.attributes.name,
    createdAt: target.attributes.pool_created_at,
    currentReserve: target.attributes.reserve_in_usd,
    pagesRead: pages,
    stillHasMore: !!cursor,
    events: events.length,
    kinds,
    firstEvent: ts[0],
    lastEvent: ts[ts.length - 1],
    orderNewestFirst: events.length > 1 ? events[0].attributes.block_timestamp >= events[events.length - 1].attributes.block_timestamp : null,
  };
  out.calls = calls;
  writeFileSync("probe-output/findings-backfill.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
