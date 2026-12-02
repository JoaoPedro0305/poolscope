/**
 * Executa uma rodada de coleta. Uso: npm run collect
 * Variáveis: COINGECKO_API_KEY, DATABASE_URL (de .env.local ou do ambiente).
 */
import { collectOnce } from "../src/collector/collect";
import { createCoinGeckoClient, onchainApi } from "../src/lib/coingecko";
import { closeDb, getDb } from "../src/lib/db";

try {
  process.loadEnvFile(".env.local");
} catch {
  /* em CI as variáveis vêm do ambiente */
}

/** Flags opcionais: --lookback-hours=24 --max-pages=60 (padrões em collectOnce). */
function flag(name: string): number | undefined {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
  const v = arg ? Number(arg.split("=")[1]) : NaN;
  return Number.isFinite(v) && v > 0 ? v : undefined;
}

async function main() {
  const sql = getDb();
  const options = {
    discoverLookbackHours: Math.min(flag("lookback-hours") ?? 3, 72),
    discoverMaxPages: Math.min(flag("max-pages") ?? 10, 100),
  };
  const result = await collectOnce(sql, (onCall) =>
    onchainApi(
      createCoinGeckoClient({
        apiKey: process.env.COINGECKO_API_KEY ?? "",
        baseUrl: process.env.COINGECKO_BASE_URL || undefined,
        maxPerMinute: Number(process.env.COINGECKO_MAX_PER_MINUTE) || 400,
        onCall,
      }),
    ),
    options,
  );
  await closeDb();
  if (result && result.status === "failed") process.exit(1);
}

main().catch(async (e) => {
  console.error(e instanceof Error ? e.message : e);
  await closeDb();
  process.exit(1);
});
