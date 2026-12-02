/**
 * Sondagem 2: liquidity_events em DEXs AMM, taxa de criação de pools fora de
 * curvas de launchpad e limite de páginas do megafilter. ~35 chamadas.
 */
import { writeFileSync } from "node:fs";
import { CoinGeckoError, coingeckoFromEnv, type JsonApiResource } from "../src/lib/coingecko";

try {
  process.loadEnvFile(".env.local");
} catch {}

let calls = 0;
const { api } = coingeckoFromEnv((r) => {
  if (!r.cached) calls++;
});
const attr = (r: JsonApiResource, k: string) => (r.attributes as Record<string, unknown>)[k];
const out: Record<string, unknown> = {};
const safe = async <T>(fn: () => Promise<T>) => {
  try {
    return await fn();
  } catch (e) {
    return { error: e instanceof CoinGeckoError ? `${e.status} ${e.message.slice(0, 200)}` : String(e) } as const;
  }
};

const AMM = "raydium,orca,raydium-clmm,meteora,meteora-damm-v2,pumpswap,meteora-dlmm-pro,saros-amm,humidifi";

async function main() {
  // A. Pools AMM (sem curvas de launchpad) criados recentemente: taxa de criação
  const amm: JsonApiResource[] = [];
  for (let page = 1; page <= 5; page++) {
    const r = await safe(() => api.megafilter({ dexes: AMM, sort: "pool_created_at_desc", page }));
    if ("error" in r) {
      out[`amm p${page}`] = r.error;
      break;
    }
    amm.push(...r.data);
    if (r.data.length < 20) break;
  }
  const byDex = amm.reduce<Record<string, number>>((a, p) => {
    const d = p.relationships?.dex?.data?.id ?? "?";
    a[d] = (a[d] ?? 0) + 1;
    return a;
  }, {});
  out.ammRecent = {
    pools: amm.length,
    byDex,
    newest: amm[0] && attr(amm[0], "pool_created_at"),
    oldest: amm.at(-1) && attr(amm.at(-1)!, "pool_created_at"),
    reserves: amm.slice(0, 10).map((p) => Math.round(Number(attr(p, "reserve_in_usd")))),
  };

  // B. Mesmo recorte com piso de US$ 10k de liquidez
  const amm10k: JsonApiResource[] = [];
  for (let page = 1; page <= 5; page++) {
    const r = await safe(() => api.megafilter({ dexes: AMM, sort: "pool_created_at_desc", reserve_in_usd_min: 10000, page }));
    if ("error" in r) break;
    amm10k.push(...r.data);
    if (r.data.length < 20) break;
  }
  out.amm10k = {
    pools: amm10k.length,
    newest: amm10k[0] && attr(amm10k[0], "pool_created_at"),
    oldest: amm10k.at(-1) && attr(amm10k.at(-1)!, "pool_created_at"),
  };

  // C. Limite de páginas do megafilter
  for (const page of [30, 50, 100]) {
    const r = await safe(() => api.megafilter({ sort: "pool_created_at_desc", page }));
    out[`megafilter page ${page}`] = "error" in r ? r.error : `${r.data.length} pools`;
  }

  // D. liquidity_events em pools AMM estabelecidos e recentes
  const top = await api.topPools(1, "h24_volume_usd_desc");
  const targets = [
    ...top.data.slice(0, 4),
    ...amm.slice(0, 3),
  ];
  const le: unknown[] = [];
  for (const p of targets) {
    const address = String(attr(p, "address"));
    const r = await safe(() => api.liquidityEvents(address));
    le.push({
      pool: attr(p, "name"),
      dex: p.relationships?.dex?.data?.id,
      created: attr(p, "pool_created_at"),
      result: "error" in r ? r.error : { count: r.data.length, first: r.data[0], meta: (r as { meta?: unknown }).meta },
    });
  }
  out.liquidityEvents = le;

  out.callsUsed = calls;
  writeFileSync("probe-output/findings2.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
