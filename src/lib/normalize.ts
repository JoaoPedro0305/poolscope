/**
 * Converte respostas JSON:API da CoinGecko em tipos internos.
 * Regra: nunca inventar valor. Campo ausente, vazio, não numérico ou não finito vira null.
 */
import type { JsonApiResource } from "./coingecko/onchain";

export function num(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function int(value: unknown): number | null {
  const n = num(value);
  return n === null ? null : Math.trunc(n);
}

export function date(value: unknown): Date | null {
  if (typeof value !== "string" || !value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "solana_ABC" -> "ABC" */
export function stripNetworkPrefix(id: string | null | undefined): string | null {
  if (!id) return null;
  const i = id.indexOf("_");
  return i >= 0 ? id.slice(i + 1) : id;
}

export interface NormalizedPool {
  address: string;
  name: string | null;
  dexId: string;
  baseTokenAddress: string | null;
  quoteTokenAddress: string | null;
  poolCreatedAt: Date | null;
  reserveUsd: number | null;
  /** Só presentes quando a requisição usa include_composition=true. */
  composition: {
    baseLiquidityUsd: number | null;
    /**
     * Liquidez verificável calculada pelo PoolScope: saldo da cotação × preço da cotação.
     * Não usamos o quote_token_liquidity_usd da API como verdade: em 02/12/2026 ele
     * divergia do saldo em 3,9% das leituras (até US$ 500 mi contra 0,06 USDC).
     */
    quoteLiquidityUsd: number | null;
    /** Valor reportado pela API, guardado só para auditoria. */
    apiQuoteLiquidityUsd: number | null;
    baseBalance: number | null;
    quoteBalance: number | null;
  } | null;
  baseTokenPriceUsd: number | null;
  quoteTokenPriceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  volume: { m5: number | null; h1: number | null; h6: number | null; h24: number | null };
  txs: {
    h1: { buys: number | null; sells: number | null };
    h24: { buys: number | null; sells: number | null; buyers: number | null; sellers: number | null };
  };
  priceChange: { h1: number | null; h24: number | null };
  launchpad: {
    graduationPercentage: number | null;
    completed: boolean | null;
    completedAt: Date | null;
    migratedTo: string | null;
  } | null;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});

export function normalizePool(r: JsonApiResource): NormalizedPool | null {
  const a = obj(r.attributes);
  const address = typeof a.address === "string" ? a.address : stripNetworkPrefix(r.id);
  const dexId = r.relationships?.dex?.data?.id;
  if (!address || !dexId) return null;

  const vol = obj(a.volume_usd);
  const tx = obj(a.transactions);
  const h1 = obj(tx.h1);
  const h24 = obj(tx.h24);
  const pc = obj(a.price_change_percentage);
  const lp = a.launchpad_details && typeof a.launchpad_details === "object" ? obj(a.launchpad_details) : null;

  return {
    address,
    name: typeof a.name === "string" ? a.name : null,
    dexId,
    baseTokenAddress: stripNetworkPrefix(r.relationships?.base_token?.data?.id),
    quoteTokenAddress: stripNetworkPrefix(r.relationships?.quote_token?.data?.id),
    poolCreatedAt: date(a.pool_created_at),
    reserveUsd: num(a.reserve_in_usd),
    composition:
      "quote_token_liquidity_usd" in a || "quote_token_balance" in a
        ? (() => {
            const quoteBalance = num(a.quote_token_balance);
            const quotePrice = num(a.quote_token_price_usd);
            return {
              baseLiquidityUsd: num(a.base_token_liquidity_usd),
              quoteLiquidityUsd: quoteBalance !== null && quotePrice !== null ? quoteBalance * quotePrice : null,
              apiQuoteLiquidityUsd: num(a.quote_token_liquidity_usd),
              baseBalance: num(a.base_token_balance),
              quoteBalance,
            };
          })()
        : null,
    baseTokenPriceUsd: num(a.base_token_price_usd),
    quoteTokenPriceUsd: num(a.quote_token_price_usd),
    fdvUsd: num(a.fdv_usd),
    marketCapUsd: num(a.market_cap_usd),
    volume: { m5: num(vol.m5), h1: num(vol.h1), h6: num(vol.h6), h24: num(vol.h24) },
    txs: {
      h1: { buys: int(h1.buys), sells: int(h1.sells) },
      h24: { buys: int(h24.buys), sells: int(h24.sells), buyers: int(h24.buyers), sellers: int(h24.sellers) },
    },
    priceChange: { h1: num(pc.h1), h24: num(pc.h24) },
    launchpad: lp
      ? {
          graduationPercentage: num(lp.graduation_percentage),
          completed: typeof lp.completed === "boolean" ? lp.completed : null,
          completedAt: date(lp.completed_at),
          migratedTo: typeof lp.migrated_destination_pool_address === "string" ? lp.migrated_destination_pool_address : null,
        }
      : null,
  };
}

export interface NormalizedToken {
  address: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  coingeckoCoinId: string | null;
}

/** Tokens do bloco `included` (requer include=base_token,quote_token). */
export function normalizeIncludedTokens(included: JsonApiResource[] | undefined): NormalizedToken[] {
  if (!included) return [];
  const out: NormalizedToken[] = [];
  for (const r of included) {
    if (r.type !== "token") continue;
    const a = obj(r.attributes);
    const address = typeof a.address === "string" ? a.address : stripNetworkPrefix(r.id);
    if (!address) continue;
    out.push({
      address,
      symbol: typeof a.symbol === "string" ? a.symbol : null,
      name: typeof a.name === "string" ? a.name : null,
      decimals: int(a.decimals),
      coingeckoCoinId: typeof a.coingecko_coin_id === "string" ? a.coingecko_coin_id : null,
    });
  }
  return out;
}

export interface NormalizedLiquidityEvent {
  id: string;
  blockTimestamp: Date;
  kind: string;
  baseTokenAmount: number | null;
  quoteTokenAmount: number | null;
  basePriceUsd: number | null;
  quotePriceUsd: number | null;
  valueUsd: number | null;
  txHash: string | null;
  fromAddress: string | null;
}

/** Evento de adição/retirada de liquidez (endpoint liquidity_events). */
export function normalizeLiquidityEvent(r: JsonApiResource): NormalizedLiquidityEvent | null {
  const a = obj(r.attributes);
  const ts = date(a.block_timestamp);
  if (!r.id || !ts || typeof a.kind !== "string") return null;
  return {
    id: r.id,
    blockTimestamp: ts,
    kind: a.kind,
    baseTokenAmount: num(a.base_token_amount),
    quoteTokenAmount: num(a.quote_token_amount),
    basePriceUsd: num(a.base_token_price_in_usd),
    quotePriceUsd: num(a.quote_token_price_in_usd),
    valueUsd: num(a.volume_in_usd),
    txHash: typeof a.tx_hash === "string" ? a.tx_hash : null,
    fromAddress: typeof a.tx_from_address === "string" ? a.tx_from_address : null,
  };
}

export interface NormalizedTokenInfo {
  address: string;
  developerAddress: string | null;
  developerHoldingPercentage: number | null;
  gtScore: number | null;
  holdersCount: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  isHoneypot: boolean | null;
}

/** Endpoint /tokens/{address}/info. "yes"/"no" viram booleanos; qualquer outra coisa vira null. */
export function normalizeTokenInfo(r: JsonApiResource): NormalizedTokenInfo | null {
  const a = obj(r.attributes);
  const address = typeof a.address === "string" ? a.address : stripNetworkPrefix(r.id);
  if (!address) return null;
  const str = (v: unknown) => (typeof v === "string" && v.length ? v : null);
  const yesNo = (v: unknown) => (v === "yes" || v === true ? true : v === "no" || v === false ? false : null);
  return {
    address,
    developerAddress: str(a.developer_address),
    developerHoldingPercentage: num(a.developer_holding_percentage),
    gtScore: num(a.gt_score),
    holdersCount: int(obj(a.holders).count),
    mintAuthority: str(a.mint_authority),
    freezeAuthority: str(a.freeze_authority),
    isHoneypot: yesNo(a.is_honeypot),
  };
}

/** Substitui endereços base58 por :addr para agregar o consumo por endpoint. */
export function endpointTemplate(path: string): string {
  return path.replace(/[1-9A-HJ-NP-Za-km-z]{32,44}(,[1-9A-HJ-NP-Za-km-z]{32,44})*/g, ":addr");
}
