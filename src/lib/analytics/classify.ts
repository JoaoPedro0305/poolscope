/**
 * Classificação interpretável (Pool Health Analysis). Não há score: cada rótulo
 * vem com a evidência numérica e a janela que o justificam. Nenhum rótulo afirma
 * que um pool é seguro ou que um token é legítimo.
 */
import {
  calculateLiquidityChangeOverWindow,
  calculateLiquidityDecay,
  calculateVolumeLiquidityRatio,
  latestSnapshot,
  WINDOWS,
} from "./metrics";
import type { Snapshot } from "./types";

export type ActivityLabel =
  | "STABLE_LIQUIDITY"
  | "GROWING_LIQUIDITY"
  | "DECLINING_LIQUIDITY"
  | "HIGH_LIQUIDITY_DECAY"
  | "HIGH_ACTIVITY"
  | "LOW_ACTIVITY"
  | "INSUFFICIENT_DATA";

export interface LabelWithEvidence {
  label: ActivityLabel;
  evidence: string;
}

/** Limiares documentados em docs/METODOLOGIA.md. */
export const THRESHOLDS = {
  stableBandPct: 10, // |variação 24 h| ≤ 10% → estável
  growingPct: 10,
  decliningPct: -10,
  highDecayPerDayPct: -20, // decay ≤ −20%/dia com r² ≥ 0,5
  highDecayMinR2: 0.5,
  highActivityVlr: 2, // volume 24 h ≥ 2× liquidez verificável
  lowActivityTxs: 10, // < 10 transações em 24 h
} as const;

const pct = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;

/** Métricas já calculadas (no TS ou na tabela pool_metrics). null = não calculável. */
export interface ActivityMetrics {
  change24hPct: number | null;
  decay7d: { percentPerDay: number; r2: number; points: number } | null;
  vlr: number | null;
  txsH24: number | null;
}

/** Fonte única dos rótulos: usada pela página do pool e pelas listas. */
export function labelsFromMetrics(m: ActivityMetrics): LabelWithEvidence[] {
  const labels: LabelWithEvidence[] = [];
  if (m.change24hPct !== null) {
    const c = m.change24hPct;
    const evidence = `quote balance ${pct(c)} over 24h`;
    if (Math.abs(c) <= THRESHOLDS.stableBandPct) labels.push({ label: "STABLE_LIQUIDITY", evidence });
    else if (c > THRESHOLDS.growingPct) labels.push({ label: "GROWING_LIQUIDITY", evidence });
    else labels.push({ label: "DECLINING_LIQUIDITY", evidence });
  }
  if (m.decay7d && m.decay7d.percentPerDay <= THRESHOLDS.highDecayPerDayPct && m.decay7d.r2 >= THRESHOLDS.highDecayMinR2) {
    labels.push({
      label: "HIGH_LIQUIDITY_DECAY",
      evidence: `${pct(m.decay7d.percentPerDay)}/day over 7 days (${m.decay7d.points} readings, r² ${m.decay7d.r2.toFixed(2)})`,
    });
  }
  if (m.vlr !== null && m.vlr >= THRESHOLDS.highActivityVlr) {
    labels.push({ label: "HIGH_ACTIVITY", evidence: `24h volume is ${m.vlr.toFixed(1)}× verifiable liquidity` });
  }
  if (m.txsH24 !== null && m.txsH24 < THRESHOLDS.lowActivityTxs) {
    labels.push({ label: "LOW_ACTIVITY", evidence: `${m.txsH24} trades in 24h` });
  }
  if (m.change24hPct === null && !m.decay7d) {
    labels.push({ label: "INSUFFICIENT_DATA", evidence: "not enough history for a 24h change or a 7-day trend" });
  }
  return labels;
}

export function classifyPoolActivity(snapshots: Snapshot[], now: Date): LabelWithEvidence[] {
  const latest = latestSnapshot(snapshots);
  if (!latest) return [{ label: "INSUFFICIENT_DATA", evidence: "no readings collected yet" }];
  const change = calculateLiquidityChangeOverWindow(snapshots, WINDOWS.h24, now);
  const decay = calculateLiquidityDecay(snapshots, WINDOWS.d7, now);
  const vlr = calculateVolumeLiquidityRatio(latest.volumeH24Usd, latest.quoteLiquidityUsd);
  return labelsFromMetrics({
    change24hPct: change.ok ? change.value.percent : null,
    decay7d: decay.ok ? { percentPerDay: decay.value.percentPerDay, r2: decay.value.r2, points: decay.value.points } : null,
    vlr: vlr.ok ? vlr.value : null,
    txsH24: latest.buysH24 !== null && latest.sellsH24 !== null ? latest.buysH24 + latest.sellsH24 : null,
  });
}

export interface PoolComparisonInput {
  address: string;
  name: string | null;
  dexId: string;
  ageDays: number | null;
  quoteLiquidityUsd: number | null;
  volumeH24Usd: number | null;
  retentionPct: number | null;
  change24hPct: number | null;
  vlr: number | null;
}

export type ComparableMetric = Exclude<keyof PoolComparisonInput, "address" | "name" | "dexId">;

/**
 * Compara pools lado a lado: para cada métrica, a posição de cada pool
 * (1 = maior valor; null quando o valor não existe, sem empurrar para o fim com zero).
 */
export function comparePools(pools: PoolComparisonInput[]) {
  const metrics: ComparableMetric[] = ["ageDays", "quoteLiquidityUsd", "volumeH24Usd", "retentionPct", "change24hPct", "vlr"];
  const ranks: Record<string, Partial<Record<ComparableMetric, number | null>>> = {};
  for (const p of pools) ranks[p.address] = {};
  for (const m of metrics) {
    const sorted = pools.filter((p) => p[m] !== null).sort((a, b) => (b[m] as number) - (a[m] as number));
    for (const p of pools) ranks[p.address][m] = p[m] === null ? null : sorted.findIndex((s) => s.address === p.address) + 1;
  }
  return { pools, metrics, ranks };
}
