/**
 * A carteira que retira a liquidez é a mesma que a API marca como developer_address do token?
 * Se for, um pool novo pode ser sinalizado na entrada, antes de qualquer retirada.
 * Uso: npx tsx scripts/probe-dev-vs-puller.mts <puller> <token1> <token2> ...
 */
import { createCoinGeckoClient } from "../src/lib/coingecko/client.ts";

try {
  process.loadEnvFile(".env.local");
} catch {}
const c = createCoinGeckoClient({ apiKey: process.env.COINGECKO_API_KEY ?? "" });
const [puller, ...tokens] = process.argv.slice(2);
for (const t of tokens) {
  const r: any = await c.get(`/onchain/networks/solana/tokens/${t}/info`, { ttlMs: 0 });
  const a = r.data.attributes;
  console.log(
    `${t.slice(0, 6)}… dev=${String(a.developer_address).slice(0, 6)}… igual=${a.developer_address === puller} ` +
      `holding=${a.developer_holding_percentage} gt_score=${a.gt_score} mint=${a.mint_authority ?? "null"} launchpad=${JSON.stringify(a.launchpad_details)?.slice(0, 80)}`,
  );
}
