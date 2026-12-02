/**
 * Indicadores de pool. Fórmulas documentadas em docs/METODOLOGIA.md.
 * Convenção: toda variação percentual carrega a janela em que foi medida.
 */
import { fail, ok, type LiquidityMetric, type Result, type Snapshot } from "./types";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const finite = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** ((atual − anterior) / anterior) × 100 */
export function calculateLiquidityChange(current: number | null, previous: number | null): Result<number> {
  if (current === null || previous === null) return fail("missing");
  if (!finite(current) || !finite(previous) || current < 0 || previous < 0) return fail("invalid");
  if (previous === 0) return fail("zero_base");
  return ok(((current - previous) / previous) * 100);
}

/** (atual / inicial) × 100 */
export function calculateLiquidityRetention(current: number | null, initial: number | null): Result<number> {
  if (current === null || initial === null) return fail("missing");
  if (!finite(current) || !finite(initial) || current < 0 || initial < 0) return fail("invalid");
  if (initial === 0) return fail("zero_base");
  return ok((current / initial) * 100);
}

export function metricOf(s: Snapshot, metric: LiquidityMetric): number | null {
  const v = s[metric];
  return finite(v) ? v : null;
}

/** Snapshot mais próximo do instante alvo, desde que dentro da tolerância. */
export function findSnapshotNear(snapshots: Snapshot[], target: Date, toleranceMs: number): Snapshot | null {
  let best: Snapshot | null = null;
  let bestDist = Infinity;
  for (const s of snapshots) {
    const d = Math.abs(s.observedAt.getTime() - target.getTime());
    if (d <= toleranceMs && d < bestDist) {
      best = s;
      bestDist = d;
    }
  }
  return best;
}

export function latestSnapshot(snapshots: Snapshot[]): Snapshot | null {
  let latest: Snapshot | null = null;
  for (const s of snapshots) if (!latest || s.observedAt > latest.observedAt) latest = s;
  return latest;
}

/** Tolerância padrão: 10% da janela, no mínimo 30 min. */
export const toleranceFor = (windowMs: number) => Math.max(0.1 * windowMs, 30 * 60_000);

export interface WindowedChange {
  percent: number;
  windowMs: number;
  from: Date;
  to: Date;
  metric: LiquidityMetric;
}

/**
 * Variação da liquidez na janela [agora − janela, agora]. Exige uma observação
 * recente (até `maxStalenessMs`) e outra perto do início da janela.
 */
export function calculateLiquidityChangeOverWindow(
  snapshots: Snapshot[],
  windowMs: number,
  now: Date,
  opts: { metric?: LiquidityMetric; maxStalenessMs?: number } = {},
): Result<WindowedChange> {
  const metric = opts.metric ?? "quoteBalance";
  const maxStaleness = opts.maxStalenessMs ?? 4 * HOUR;
  const end = latestSnapshot(snapshots);
  if (!end) return fail("insufficient_history", "sem observações");
  if (now.getTime() - end.observedAt.getTime() > maxStaleness) return fail("stale");
  const start = findSnapshotNear(snapshots, new Date(end.observedAt.getTime() - windowMs), toleranceFor(windowMs));
  if (!start || start === end) return fail("insufficient_history", "sem observação no início da janela");
  const change = calculateLiquidityChange(metricOf(end, metric), metricOf(start, metric));
  if (!change.ok) return change;
  return ok({ percent: change.value, windowMs, from: start.observedAt, to: end.observedAt, metric });
}

export interface DecayEstimate {
  /** Variação média por dia (%), ajustada por regressão log-linear. Negativo = deterioração. */
  percentPerDay: number;
  /** Qualidade do ajuste (0–1). */
  r2: number;
  points: number;
  windowMs: number;
  from: Date;
  to: Date;
}

/**
 * Liquidity Decay: inclinação de ln(liquidez) contra o tempo na janela, convertida
 * para % ao dia: (e^(b·1 dia) − 1) × 100. Usa só pontos com liquidez > 0.
 * Exige ≥ 3 pontos cobrindo ≥ 25% da janela.
 */
export function calculateLiquidityDecay(
  snapshots: Snapshot[],
  windowMs: number,
  now: Date,
  opts: { metric?: LiquidityMetric; minPoints?: number } = {},
): Result<DecayEstimate> {
  const metric = opts.metric ?? "quoteBalance";
  const minPoints = opts.minPoints ?? 3;
  const startMs = now.getTime() - windowMs;
  const pts = snapshots
    .filter((s) => s.observedAt.getTime() >= startMs && s.observedAt.getTime() <= now.getTime())
    .map((s) => ({ t: s.observedAt.getTime(), v: metricOf(s, metric) }))
    .filter((p): p is { t: number; v: number } => p.v !== null && p.v > 0)
    .sort((a, b) => a.t - b.t);
  if (pts.length < minPoints) return fail("insufficient_history", `${pts.length} pontos válidos`);
  const span = pts[pts.length - 1].t - pts[0].t;
  if (span < 0.25 * windowMs) return fail("insufficient_history", "observações cobrem pouco da janela");

  const t0 = pts[0].t;
  const xs = pts.map((p) => (p.t - t0) / DAY);
  const ys = pts.map((p) => Math.log(p.v));
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  if (sxx === 0) return fail("insufficient_history", "todas as observações no mesmo instante");
  const slope = sxy / sxx;
  const r2 = syy === 0 ? 1 : (sxy * sxy) / (sxx * syy);
  return ok({
    percentPerDay: (Math.exp(slope) - 1) * 100,
    r2,
    points: n,
    windowMs,
    from: new Date(pts[0].t),
    to: new Date(pts[n - 1].t),
  });
}

/** Abaixo disso a liquidez é residual (mesmo limite do estado DRAINED) e a razão perde sentido. */
export const MIN_LIQUIDITY_FOR_RATIO_USD = 250;

/**
 * Volume 24 h ÷ liquidez verificável (lado da cotação, USD).
 * Mede giro por dólar de liquidez real. Alto não significa manipulação nem risco.
 * Com liquidez residual (< US$ 250) a divisão explode (ex.: 4,7 × 10¹⁴ num pool
 * drenado a centavos) e não é calculada.
 */
export function calculateVolumeLiquidityRatio(volumeH24Usd: number | null, quoteLiquidityUsd: number | null): Result<number> {
  if (volumeH24Usd === null || quoteLiquidityUsd === null) return fail("missing");
  if (!finite(volumeH24Usd) || !finite(quoteLiquidityUsd) || volumeH24Usd < 0 || quoteLiquidityUsd < 0) return fail("invalid");
  if (quoteLiquidityUsd < MIN_LIQUIDITY_FOR_RATIO_USD) return fail("zero_base", "liquidez residual");
  return ok(volumeH24Usd / quoteLiquidityUsd);
}

export interface PoolAge {
  hours: number;
  days: number;
}

export function calculatePoolAge(createdAt: Date | null, now: Date): Result<PoolAge> {
  if (!createdAt) return fail("missing");
  const ms = now.getTime() - createdAt.getTime();
  if (!Number.isFinite(ms)) return fail("invalid");
  if (ms < -5 * 60_000) return fail("invalid", "data de criação no futuro");
  const safe = Math.max(ms, 0);
  return ok({ hours: safe / HOUR, days: safe / DAY });
}

export const WINDOWS = { h1: HOUR, h24: DAY, d7: 7 * DAY, d30: 30 * DAY } as const;
