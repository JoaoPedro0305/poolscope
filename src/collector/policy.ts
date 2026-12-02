/**
 * Regras puras do coletor: quais DEXs entram em cada universo, amostragem,
 * nível (tier) de cada pool e quando ele precisa de novo snapshot.
 * Valores documentados em docs/PLANO-TECNICO.md.
 */

/**
 * DEXs de curva de lançamento (bonding curve). Classificação nossa, revisada
 * contra /onchain/networks/solana/dexes em 02/12/2026.
 */
export const CURVE_DEXES = [
  "pump-fun",
  "letsbonk-fun",
  "meteora-dbc",
  "raydium-launchlab",
  "moonshot",
  "moonit",
  "boop-fun",
  "bags-fm",
  "wavebreak",
  "token-mill",
  "memefun",
  "stonkfun",
  "printr-v2",
  "clanker-solana",
  "zora",
  "daos-fun",
  "virtuals-solana",
  "easya-kickstart",
  "heaven",
] as const;

/** DEXs AMM/CLMM/DLMM onde a liquidez é de LPs (universo principal). */
export const AMM_DEXES = [
  "raydium",
  "raydium-clmm",
  "orca",
  "meteora",
  "meteora-damm-v2",
  "meteora-dlmm-pro",
  "pumpswap",
  "fluxbeam",
  "saros-amm",
  "saros-dlmm",
  "byreal",
  "pancakeswap-v3-solana",
  "defituna",
  "dexlab",
  "deepswap",
] as const;

/** Pré-filtro enviado ao megafilter (reserve_in_usd soma os dois lados). */
export const AMM_MIN_RESERVE_USD = 25_000;
/**
 * Critério real de entrada: lado da moeda de cotação (dinheiro verificável) em USD.
 * Exclui pools com liquidez "fabricada" pelo preço do próprio token.
 */
export const AMM_MIN_QUOTE_LIQUIDITY_USD = 12_500;
/** Moedas de cotação aceitas: só ativos com mercado externo profundo. */
export const QUOTE_ALLOWLIST: Record<string, string> = {
  So11111111111111111111111111111111111111112: "SOL",
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
};
/** 1 em cada CURVE_SAMPLE_MOD curvas entra na amostra. */
export const CURVE_SAMPLE_MOD = 10;
/** Liquidez verificável (lado da cotação) abaixo disso: pool vai para o nível "cold". */
export const DUST_QUOTE_LIQUIDITY_USD = 250;

/**
 * Fração mínima da reserva que precisa estar do lado da cotação na entrada.
 * Pools AMM recém-criados ficam perto de 0,5. Casos medidos em 02/12/2026: pools
 * CLMM com 200 SOL ou 15k–100k USDC exatos contra "reservas" de US$ 14 mi a 73 bi
 * (FDV ≈ reserva, quase sem vendedores) ficaram todos abaixo de 0,08; os legítimos, ~0,5.
 */
export const MIN_QUOTE_SHARE_AT_ENTRY = 0.2;

export type EntryVerdict = "ok" | "quote_not_allowed" | "no_composition" | "below_floor" | "imbalanced";

export function ammEntryVerdict(p: {
  quoteTokenAddress: string | null;
  quoteLiquidityUsd: number | null;
  reserveUsd?: number | null;
}): EntryVerdict {
  if (!p.quoteTokenAddress || !(p.quoteTokenAddress in QUOTE_ALLOWLIST)) return "quote_not_allowed";
  if (p.quoteLiquidityUsd === null) return "no_composition";
  if (p.quoteLiquidityUsd < AMM_MIN_QUOTE_LIQUIDITY_USD) return "below_floor";
  if (p.reserveUsd && p.reserveUsd > 0 && p.quoteLiquidityUsd / p.reserveUsd < MIN_QUOTE_SHARE_AT_ENTRY) return "imbalanced";
  return "ok";
}
export const YOUNG_AGE_HOURS = 48;

export const SNAPSHOT_INTERVAL_MIN: Record<Tier, number> = { young: 55, mature: 175, cold: 715 };
/** Snapshots mais velhos que isso ficam reduzidos a 1 por pool por dia (UTC). */
export const FULL_RESOLUTION_DAYS = 7;
/**
 * Queda que dispara a busca de liquidity_events (para atribuir a causa: retirada
 * pelo LP ou esvaziamento por vendas). Lado da cotação em USD entre duas observações.
 */
export const DRAIN_TRIGGER_DROP = 0.5;
export const DRAIN_TRIGGER_MIN_PREV_USD = 1_000;
export const EVENTS_MAX_PER_RUN = 60;

export function isDrainTrigger(prevQuoteUsd: number | null, currQuoteUsd: number | null): boolean {
  if (prevQuoteUsd === null || currQuoteUsd === null || prevQuoteUsd < DRAIN_TRIGGER_MIN_PREV_USD) return false;
  return currQuoteUsd <= prevQuoteUsd * (1 - DRAIN_TRIGGER_DROP) || (currQuoteUsd < DUST_QUOTE_LIQUIDITY_USD && prevQuoteUsd >= DUST_QUOTE_LIQUIDITY_USD);
}

/** Ausências consecutivas no pools/multi antes de checar o endpoint individual. */
export const MISSING_STREAK_CHECK = 3;

export type Tier = "young" | "mature" | "cold";
export type Universe = "amm" | "curve_sample" | "migrated" | "manual";

/**
 * Amostragem sistemática determinística: depende só do endereço (base58 é
 * efetivamente aleatório), não da ordem ou do horário em que o pool aparece.
 */
export function sampleBucket(address: string, mod = CURVE_SAMPLE_MOD): number {
  let h = 2166136261; // FNV-1a 32 bits
  for (let i = 0; i < address.length; i++) {
    h ^= address.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % mod;
}

export function inCurveSample(address: string): boolean {
  return sampleBucket(address) === 0;
}

export function tierFor(p: {
  universe: Universe;
  poolCreatedAt: Date | null;
  /** Liquidez verificável (lado da cotação) mais recente; null = desconhecida. */
  lastQuoteLiquidityUsd: number | null;
  launchpadCompleted: boolean | null;
  now: Date;
}): Tier {
  if (p.universe === "curve_sample" && p.launchpadCompleted) return "cold";
  if (p.lastQuoteLiquidityUsd !== null && p.lastQuoteLiquidityUsd < DUST_QUOTE_LIQUIDITY_USD) return "cold";
  if (p.poolCreatedAt && p.now.getTime() - p.poolCreatedAt.getTime() < YOUNG_AGE_HOURS * 3_600_000) return "young";
  return "mature";
}

export function isDue(tier: Tier, lastSeenAt: Date | null, now: Date): boolean {
  if (!lastSeenAt) return true;
  return now.getTime() - lastSeenAt.getTime() >= SNAPSHOT_INTERVAL_MIN[tier] * 60_000;
}
