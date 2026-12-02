import { createCoinGeckoClient } from "../src/lib/coingecko/client.ts";
try { process.loadEnvFile(".env.local"); } catch {}
const c = createCoinGeckoClient({ apiKey: process.env.COINGECKO_API_KEY ?? "" });
for (const age of [12, 48, 24 * 4, 24 * 7, 24 * 14]) {
  const r: any = await c.get("/onchain/pools/megafilter", { query: { networks: "solana", dexes: "pumpswap", pool_created_hour_min: age, pool_created_hour_max: age + 6, sort: "h24_volume_usd_desc", reserve_in_usd_min: 10000, page: 1 }, ttlMs: 0 });
  const rows: string[] = [];
  for (const p of r.data.slice(0, 3)) {
    const e: any = await c.get(`/onchain/networks/solana/pools/${p.attributes.address}/liquidity_events`, { ttlMs: 0 });
    const ts = e.data.map((x: any) => x.attributes.block_timestamp).sort();
    rows.push(`${p.attributes.name.slice(0, 14).padEnd(14)} criado ${p.attributes.pool_created_at} eventos=${e.data.length} cursor=${e.meta?.next_cursor ? "sim" : "não"} ${ts[0] ?? ""}..${ts.at(-1) ?? ""}`);
  }
  console.log(`idade ~${age}h:\n  ` + rows.join("\n  "));
}
