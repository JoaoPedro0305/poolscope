import { createCoinGeckoClient, type CallRecord } from "./client";
import { onchainApi } from "./onchain";

export * from "./client";
export * from "./onchain";

/** Monta o cliente a partir das variáveis de ambiente (somente servidor). */
export function coingeckoFromEnv(onCall?: (r: CallRecord) => void) {
  const apiKey = process.env.COINGECKO_API_KEY ?? "";
  const client = createCoinGeckoClient({
    apiKey,
    baseUrl: process.env.COINGECKO_BASE_URL || undefined,
    maxPerMinute: Number(process.env.COINGECKO_MAX_PER_MINUTE) || 400,
    onCall,
  });
  return { client, api: onchainApi(client) };
}
