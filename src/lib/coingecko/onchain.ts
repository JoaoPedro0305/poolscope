/**
 * Funções finas para os endpoints on-chain (GeckoTerminal) usados pelo PoolScope.
 * Cada uma corresponde a um endpoint documentado em https://docs.coingecko.com.
 * As respostas voltam no formato JSON:API cru; a normalização fica em outra camada.
 */
import type { CoinGeckoClient } from "./client";

export const NETWORK = "solana";

/** Endereço Solana: base58, 32 a 44 caracteres. */
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function assertSolanaAddress(address: string): string {
  if (!SOLANA_ADDRESS.test(address)) throw new Error(`Endereço Solana inválido: ${address.slice(0, 60)}`);
  return address;
}

export function chunk<T>(items: T[], size: number): T[][] {
  if (size < 1) throw new Error("size deve ser >= 1");
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export interface JsonApiResource<A = Record<string, unknown>> {
  id: string;
  type: string;
  attributes: A;
  relationships?: Record<string, { data: { id: string; type: string } | null }>;
}

export interface JsonApiList<A = Record<string, unknown>> {
  data: JsonApiResource<A>[];
  included?: JsonApiResource[];
}

export interface JsonApiOne<A = Record<string, unknown>> {
  data: JsonApiResource<A>;
  included?: JsonApiResource[];
}

const n = (path: string) => `/onchain/networks/${NETWORK}${path}`;

export interface WalletBalance {
  network: string;
  address: string;
  token_type: string;
  name: string | null;
  symbol: string | null;
  balance: string | null;
  price_usd: string | null;
  value_usd: string | null;
  coingecko_coin_id: string | null;
}

export interface WalletBalancesAttributes {
  wallet_address: string;
  total_value_usd: string | null;
  total_holdings: number | null;
  balances: WalletBalance[];
}

export function onchainApi(client: CoinGeckoClient) {
  return {
    dexes: (page = 1) => client.get<JsonApiList>(n("/dexes"), { query: { page }, ttlMs: 3_600_000 }),

    newPools: (page = 1, include = "base_token,quote_token,dex") =>
      client.get<JsonApiList>(n("/new_pools"), { query: { page, include }, ttlMs: 0 }),

    topPools: (page = 1, sort: "h24_tx_count_desc" | "h24_volume_usd_desc" = "h24_tx_count_desc") =>
      client.get<JsonApiList>(n("/pools"), { query: { page, sort, include: "base_token,quote_token,dex" } }),

    /** Analyst+. Parâmetros conforme a referência do endpoint /onchain/pools/megafilter. */
    megafilter: (query: Record<string, string | number | boolean | undefined>) =>
      client.get<JsonApiList>("/onchain/pools/megafilter", { query: { networks: NETWORK, ...query }, ttlMs: 0 }),

    pool: (address: string, opts: { composition?: boolean } = {}) =>
      client.get<JsonApiOne>(n(`/pools/${assertSolanaAddress(address)}`), {
        query: { include: "base_token,quote_token,dex", include_composition: opts.composition || undefined },
        ttlMs: 30_000,
      }),

    /**
     * Máx. 50 endereços (medido). Endereços não encontrados são ignorados pela API:
     * compare a resposta com o pedido. include_composition traz o lado da cotação.
     */
    poolsMulti: (addresses: string[]) => {
      if (addresses.length > 50) throw new Error("pools/multi aceita no máximo 50 endereços");
      return client.get<JsonApiList>(n(`/pools/multi/${addresses.map(assertSolanaAddress).join(",")}`), {
        query: { include: "base_token,quote_token,dex", include_composition: true },
        ttlMs: 0,
      });
    },

    poolInfo: (address: string) => client.get<JsonApiList>(n(`/pools/${assertSolanaAddress(address)}/info`), { ttlMs: 3_600_000 }),

    poolOhlcv: (
      address: string,
      timeframe: "day" | "hour" | "minute",
      opts: { aggregate?: number; limit?: number; beforeTimestamp?: number; currency?: "usd" | "token" } = {},
    ) =>
      client.get<JsonApiOne<{ ohlcv_list: [number, number, number, number, number, number][] }>>(
        n(`/pools/${assertSolanaAddress(address)}/ohlcv/${timeframe}`),
        {
          query: {
            aggregate: opts.aggregate,
            limit: opts.limit ?? 1000,
            before_timestamp: opts.beforeTimestamp,
            currency: opts.currency ?? "usd",
          },
          ttlMs: 300_000,
        },
      ),

    poolTrades: (address: string) => client.get<JsonApiList>(n(`/pools/${assertSolanaAddress(address)}/trades`), { ttlMs: 30_000 }),

    /** Analyst+. Formato da resposta a confirmar pelo script de sondagem. */
    liquidityEvents: (address: string, query: Record<string, string | number | undefined> = {}) =>
      client.get<JsonApiList>(n(`/pools/${assertSolanaAddress(address)}/liquidity_events`), { query, ttlMs: 300_000 }),

    token: (address: string) =>
      client.get<JsonApiOne>(n(`/tokens/${assertSolanaAddress(address)}`), { ttlMs: 300_000 }),

    tokensMulti: (addresses: string[]) =>
      client.get<JsonApiList>(n(`/tokens/multi/${addresses.map(assertSolanaAddress).join(",")}`), { ttlMs: 300_000 }),

    tokenInfo: (address: string) =>
      client.get<JsonApiOne>(n(`/tokens/${assertSolanaAddress(address)}/info`), { ttlMs: 3_600_000 }),

    /** Analyst+. */
    topHolders: (address: string) =>
      client.get<JsonApiOne>(n(`/tokens/${assertSolanaAddress(address)}/top_holders`), { ttlMs: 3_600_000 }),

    /** Analyst+. Saldos de tokens de uma carteira em várias redes (inclui Solana). */
    walletBalances: (wallet: string) =>
      client.get<JsonApiOne<WalletBalancesAttributes>>(`/onchain/wallets/${assertSolanaAddress(wallet)}/balances`, {
        query: { networks: NETWORK },
        ttlMs: 300_000,
      }),

    searchPools: (query: string, page = 1) =>
      client.get<JsonApiList>("/onchain/search/pools", { query: { query: query.slice(0, 100), network: NETWORK, page } }),
  };
}

export type OnchainApi = ReturnType<typeof onchainApi>;
