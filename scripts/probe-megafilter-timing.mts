/**
 * Mede o tempo de resposta do megafilter conforme a lista de DEXs e os filtros,
 * para entender os 408 (Request timed out) da descoberta. ~12 chamadas.
 */
import { createCoinGeckoClient } from "../src/lib/coingecko/client.ts";
import { AMM_DEXES, AMM_MIN_RESERVE_USD } from "../src/collector/policy.ts";

try {
  process.loadEnvFile(".env.local");
} catch {}
const c = createCoinGeckoClient({ apiKey: process.env.COINGECKO_API_KEY ?? "", maxRetries: 0 });

const variants: [string, Record<string, string | number>][] = [
  ["todas as AMM, reserve≥25k", { dexes: AMM_DEXES.join(","), reserve_in_usd_min: AMM_MIN_RESERVE_USD }],
  ["todas as AMM, reserve≥25k, idade ≤3h", { dexes: AMM_DEXES.join(","), reserve_in_usd_min: AMM_MIN_RESERVE_USD, pool_created_hour_max: 3 }],
  ["pumpswap, reserve≥25k", { dexes: "pumpswap", reserve_in_usd_min: AMM_MIN_RESERVE_USD }],
  ["meteora-damm-v2, reserve≥25k", { dexes: "meteora-damm-v2", reserve_in_usd_min: AMM_MIN_RESERVE_USD }],
  ["demais AMM, reserve≥25k", { dexes: AMM_DEXES.filter((d) => d !== "pumpswap" && d !== "meteora-damm-v2").join(","), reserve_in_usd_min: AMM_MIN_RESERVE_USD }],
  ["sem filtro de dex, reserve≥25k, idade ≤3h", { reserve_in_usd_min: AMM_MIN_RESERVE_USD, pool_created_hour_max: 3 }],
];

for (const [label, q] of variants) {
  for (let i = 0; i < 2; i++) {
    const t = Date.now();
    try {
      const r = await c.get<{ data: unknown[] }>("/onchain/pools/megafilter", {
        query: { networks: "solana", sort: "pool_created_at_desc", page: 1, ...q },
        ttlMs: 0,
      });
      console.log(`${label.padEnd(44)} ${String(Date.now() - t).padStart(6)} ms  ${r.data.length} pools`);
    } catch (e) {
      console.log(`${label.padEnd(44)} ${String(Date.now() - t).padStart(6)} ms  ERRO ${(e as Error).message.slice(0, 80)}`);
    }
  }
}
