/**
 * Formato de /onchain/wallets/{address}/balances para uma carteira Solana.
 * Uso: npx tsx scripts/probe-wallet.mts <wallet>
 */
import { CoinGeckoError, createCoinGeckoClient } from "../src/lib/coingecko/client.ts";

try {
  process.loadEnvFile(".env.local");
} catch {}
const c = createCoinGeckoClient({ apiKey: process.env.COINGECKO_API_KEY ?? "", maxRetries: 0 });
const wallet = process.argv[2];
for (const query of [{}, { networks: "solana" }, { network: "solana" }]) {
  try {
    const r: any = await c.get(`/onchain/wallets/${wallet}/balances`, { query, ttlMs: 0 });
    const items = r.data ?? [];
    console.log(`query ${JSON.stringify(query)} -> ${Array.isArray(items) ? items.length : typeof items} itens; chaves topo: ${Object.keys(r).join(",")}`);
    const first = Array.isArray(items) ? items[0] : items;
    console.log(JSON.stringify(first, null, 1)?.slice(0, 1200));
    if (r.meta) console.log("meta", JSON.stringify(r.meta).slice(0, 300));
    break;
  } catch (e) {
    console.log(`query ${JSON.stringify(query)} -> ${e instanceof CoinGeckoError ? `${e.status} ${e.message.slice(0, 200)}` : e}`);
  }
}
