/**
 * Estados de sobrevivência e taxas por coorte.
 * Ausência de dados não é tratada como morte: UNAVAILABLE exige 404 confirmado,
 * e UNKNOWN fica fora do denominador.
 */
import { calculateLiquidityRetention, findSnapshotNear, toleranceFor } from "./metrics";
import { fail, ok, type PoolMeta, type Result, type Snapshot } from "./types";

export type PoolState = "ACTIVE" | "DORMANT" | "DRAINED" | "MIGRATED" | "UNAVAILABLE" | "UNKNOWN";

/** Abaixo disso o lado da cotação é residual (USD). */
export const DRAINED_ABS_USD = 250;
/** Abaixo desta retenção do saldo inicial da cotação (%), o pool é considerado drenado. */
export const DRAINED_RETENTION_PCT = 5;

export interface StateAt {
  state: PoolState;
  /** Por que o estado foi atribuído, em termos dos dados. */
  evidence: string;
  snapshot: Snapshot | null;
  retentionPct: number | null;
}

/** Estado do pool no instante `at`, a partir do snapshot mais próximo dentro da tolerância. */
export function classifyPoolStateAt(pool: PoolMeta, snapshots: Snapshot[], at: Date, toleranceMs: number): StateAt {
  if (pool.launchpadCompleted && pool.launchpadCompletedAt && pool.launchpadCompletedAt <= at) {
    return { state: "MIGRATED", evidence: `curva concluída em ${pool.launchpadCompletedAt.toISOString()}`, snapshot: null, retentionPct: null };
  }
  if (pool.unavailableAt && pool.unavailableAt <= at) {
    return { state: "UNAVAILABLE", evidence: "ausente do pools/multi e 404 no endpoint individual", snapshot: null, retentionPct: null };
  }
  const s = findSnapshotNear(snapshots, at, toleranceMs);
  if (!s) return { state: "UNKNOWN", evidence: "sem observação dentro da tolerância", snapshot: null, retentionPct: null };

  const retention = calculateLiquidityRetention(s.quoteBalance, pool.initialQuoteBalance);
  const retentionPct = retention.ok ? retention.value : null;
  if (s.quoteLiquidityUsd !== null && s.quoteLiquidityUsd < DRAINED_ABS_USD) {
    return { state: "DRAINED", evidence: `lado da cotação US$ ${s.quoteLiquidityUsd.toFixed(0)} < US$ ${DRAINED_ABS_USD}`, snapshot: s, retentionPct };
  }
  if (retentionPct !== null && retentionPct < DRAINED_RETENTION_PCT) {
    return { state: "DRAINED", evidence: `retenção do saldo da cotação ${retentionPct.toFixed(1)}% < ${DRAINED_RETENTION_PCT}%`, snapshot: s, retentionPct };
  }
  if (s.quoteLiquidityUsd === null && s.quoteBalance === null) {
    return { state: "UNKNOWN", evidence: "observação sem composição do pool", snapshot: s, retentionPct };
  }
  const txs = (s.buysH24 ?? 0) + (s.sellsH24 ?? 0);
  if (s.buysH24 === null && s.sellsH24 === null) {
    return { state: "UNKNOWN", evidence: "observação sem contagem de transações", snapshot: s, retentionPct };
  }
  if (txs === 0) return { state: "DORMANT", evidence: "liquidez presente, 0 transações em 24 h", snapshot: s, retentionPct };
  return { state: "ACTIVE", evidence: `${txs} transações em 24 h`, snapshot: s, retentionPct };
}

export type HorizonState = StateAt | { state: "NOT_REACHED"; evidence: string; snapshot: null; retentionPct: null };

/** Estado no horizonte (criação + h). Se o horizonte ainda não chegou, NOT_REACHED. */
export function stateAtHorizon(pool: PoolMeta, snapshots: Snapshot[], horizonMs: number, now: Date): HorizonState {
  if (!pool.poolCreatedAt) return { state: "UNKNOWN", evidence: "data de criação ausente", snapshot: null, retentionPct: null };
  const target = new Date(pool.poolCreatedAt.getTime() + horizonMs);
  const tol = toleranceFor(horizonMs);
  if (target > now) {
    return { state: "NOT_REACHED", evidence: "horizonte no futuro", snapshot: null, retentionPct: null };
  }
  return classifyPoolStateAt(pool, snapshots, target, tol);
}

export interface SurvivalSummary {
  cohortSize: number;
  counts: Record<PoolState | "NOT_REACHED", number>;
  /** Pools com estado conhecido no horizonte: exclui UNKNOWN, NOT_REACHED e MIGRATED. */
  evaluable: number;
  /** ACTIVE ÷ avaliáveis. */
  survivalRate: number;
  /** Intervalo de confiança de Wilson 95%. */
  ci95: [number, number];
}

export function wilsonInterval(successes: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 0];
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

/**
 * Taxa de sobrevivência = ACTIVE ÷ (coorte − UNKNOWN − NOT_REACHED − MIGRATED).
 * MIGRATED sai do denominador porque o pool não morreu: a liquidez foi para outro pool.
 */
export function calculateSurvivalRate(states: Array<{ state: PoolState | "NOT_REACHED" }>, minEvaluable = 1): Result<SurvivalSummary> {
  const counts: SurvivalSummary["counts"] = {
    ACTIVE: 0,
    DORMANT: 0,
    DRAINED: 0,
    MIGRATED: 0,
    UNAVAILABLE: 0,
    UNKNOWN: 0,
    NOT_REACHED: 0,
  };
  for (const s of states) counts[s.state]++;
  const evaluable = states.length - counts.UNKNOWN - counts.NOT_REACHED - counts.MIGRATED;
  if (states.length === 0) return fail("missing", "coorte vazia");
  if (evaluable < minEvaluable) return fail("insufficient_history", `${evaluable} pools avaliáveis`);
  return ok({
    cohortSize: states.length,
    counts,
    evaluable,
    survivalRate: counts.ACTIVE / evaluable,
    ci95: wilsonInterval(counts.ACTIVE, evaluable),
  });
}
