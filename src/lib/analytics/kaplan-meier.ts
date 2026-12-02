/**
 * Estimador de Kaplan–Meier com entrada atrasada (truncamento à esquerda).
 *
 * Cada pool só entra no conjunto em risco a partir do momento em que passou a ser
 * observado (`entry`, tempo desde a criação). Pools sem o evento até a última
 * observação são censurados em `exit`. Assim pools jovens e antigos, e pools que
 * entraram tarde no acompanhamento, contribuem só pelo período em que foram vistos.
 *
 * S(t) = Π_{tᵢ ≤ t} (1 − dᵢ / nᵢ), com nᵢ = #{entry < tᵢ ≤ exit}.
 * Variância de Greenwood para o intervalo de 95% (escala log-log).
 */

export interface SurvivalObservation {
  /** Tempo desde a criação em que o pool passou a ser observado (≥ 0). */
  entry: number;
  /** Tempo do evento, ou da última observação se censurado (> entry). */
  exit: number;
  event: boolean;
}

export interface KmPoint {
  t: number;
  survival: number;
  atRisk: number;
  events: number;
  lower: number;
  upper: number;
}

export function kaplanMeier(observations: SurvivalObservation[]): KmPoint[] {
  const obs = observations.filter(
    (o) => Number.isFinite(o.entry) && Number.isFinite(o.exit) && o.entry >= 0 && o.exit > o.entry,
  );
  const eventTimes = [...new Set(obs.filter((o) => o.event).map((o) => o.exit))].sort((a, b) => a - b);
  const points: KmPoint[] = [];
  let s = 1;
  let greenwood = 0;
  for (const t of eventTimes) {
    const atRisk = obs.filter((o) => o.entry < t && o.exit >= t).length;
    const events = obs.filter((o) => o.event && o.exit === t).length;
    if (atRisk === 0) continue;
    s *= 1 - events / atRisk;
    if (atRisk > events) greenwood += events / (atRisk * (atRisk - events));
    const [lower, upper] = logLogInterval(s, greenwood);
    points.push({ t, survival: s, atRisk, events, lower, upper });
  }
  return points;
}

function logLogInterval(s: number, greenwood: number, z = 1.96): [number, number] {
  if (s <= 0) return [0, 0];
  if (s >= 1 || greenwood === 0) return [s, s];
  const logS = Math.log(s);
  const se = Math.sqrt(greenwood) / Math.abs(logS);
  const lo = Math.pow(s, Math.exp(z * se));
  const hi = Math.pow(s, Math.exp(-z * se));
  return [Math.max(0, lo), Math.min(1, hi)];
}

/** S(t) no instante t (função escada). null quando ninguém esteve em risco até t. */
export function survivalAt(curve: KmPoint[], t: number, observations: SurvivalObservation[]): KmPoint | null {
  const everAtRisk = observations.some((o) => o.entry < t);
  if (!everAtRisk) return null;
  let last: KmPoint | null = null;
  for (const p of curve) {
    if (p.t <= t) last = p;
    else break;
  }
  const atRisk = observations.filter((o) => o.entry < t && o.exit >= t).length;
  return last
    ? { ...last, t, atRisk }
    : { t, survival: 1, atRisk, events: 0, lower: 1, upper: 1 };
}
