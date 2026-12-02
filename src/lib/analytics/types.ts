/** Tipos do motor de análise. Nenhuma função deste módulo faz I/O. */

/** Resultado que nunca inventa valor: ou há número, ou há o motivo de não haver. */
export type Result<T> = { ok: true; value: T } | { ok: false; reason: Reason; detail?: string };

export type Reason =
  | "missing" // dado ausente
  | "invalid" // valor não finito, negativo onde não pode, data no futuro
  | "zero_base" // divisão por zero (base 0)
  | "insufficient_history" // poucos pontos para o cálculo
  | "stale" // observação mais recente velha demais
  | "not_reached"; // horizonte ainda no futuro

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T = never>(reason: Reason, detail?: string): Result<T> => ({ ok: false, reason, detail });

export interface Snapshot {
  observedAt: Date;
  /** Lado da moeda de cotação em USD (liquidez verificável). */
  quoteLiquidityUsd: number | null;
  /** Lado da moeda de cotação em unidades (SOL, USDC...). Imune ao preço do SOL. */
  quoteBalance: number | null;
  reserveUsd: number | null;
  volumeH24Usd: number | null;
  buysH24: number | null;
  sellsH24: number | null;
  buyersH24?: number | null;
}

export interface PoolMeta {
  address: string;
  poolCreatedAt: Date | null;
  initialQuoteBalance: number | null;
  initialQuoteLiquidityUsd: number | null;
  unavailableAt: Date | null;
  launchpadCompleted: boolean | null;
  launchpadCompletedAt: Date | null;
}

/** Métrica de liquidez usada nos cálculos. Padrão: saldo em unidades da cotação. */
export type LiquidityMetric = "quoteBalance" | "quoteLiquidityUsd" | "reserveUsd";
