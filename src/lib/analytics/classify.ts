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

export function classifyPoolActivity(snapshots: Snapshot[], now: Date): LabelWithEvidence[] {
  const labels: LabelWithEvidence[] = [];
  const latest = latestSnapshot(snapshots);
  if (!latest) return [{ label: "INSUFFICIENT_DATA", evidence: "nenhuma observação coletada" }];

  const change = calculateLiquidityChangeOverWindow(snapshots, WINDOWS.h24, now);
  if (change.ok) {
    const c = change.value.percent;
    if (Math.abs(c) <= THRESHOLDS.stableBandPct) labels.push({ label: "STABLE_LIQUIDITY", evidence: `saldo da cotação ${pct(c)} em 24 h` });
    else if (c > THRESHOLDS.growingPct) labels.push({ label: "GROWING_LIQUIDITY", evidence: `saldo da cotação ${pct(c)} em 24 h` });
    else labels.push({ label: "DECLINING_LIQUIDITY", evidence: `saldo da cotação ${pct(c)} em 24 h` });
  }

  const decay = calculateLiquidityDecay(snapshots, WINDOWS.d7, now);
  if (decay.ok && decay.value.percentPerDay <= THRESHOLDS.highDecayPerDayPct && decay.value.r2 >= THRESHOLDS.highDecayMinR2) {
    labels.push({
      label: "HIGH_LIQUIDITY_DECAY",
      evidence: `${pct(decay.value.percentPerDay)}/dia na janela de 7 d (${decay.value.points} pontos, r² ${decay.value.r2.toFixed(2)})`,
    });
  }

  const vlr = calculateVolumeLiquidityRatio(latest.volumeH24Usd, latest.quoteLiquidityUsd);
  if (vlr.ok && vlr.value >= THRESHOLDS.highActivityVlr) {
    labels.push({ label: "HIGH_ACTIVITY", evidence: `volume 24 h = ${vlr.value.toFixed(1)}× a liquidez verificável` });
  }
  if (latest.buysH24 !== null && latest.sellsH24 !== null) {
    const txs = latest.buysH24 + latest.sellsH24;
    if (txs < THRESHOLDS.lowActivityTxs) labels.push({ label: "LOW_ACTIVITY", evidence: `${txs} transações em 24 h` });
  }

  if (!change.ok && !decay.ok) {
    labels.push({ label: "INSUFFICIENT_DATA", evidence: "histórico insuficiente para medir variação de 24 h ou tendência de 7 d" });
  }
  return labels;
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
