import { kaplanMeier, survivalAt, type SurvivalObservation } from "./analytics";

export interface KmChartPoint {
  /** horas desde a criação */
  h: number;
  /** % ainda sem retirada */
  s: number;
  band: [number, number];
  atRisk: number;
}

/** Curva em degraus (% ainda sem retirada) para o gráfico, até maxHours. */
export function kmPoints(observations: SurvivalObservation[], maxHours: number): KmChartPoint[] {
  const km = kaplanMeier(observations);
  const maxObserved = Math.max(0, ...observations.map((o) => o.exit)) / 60;
  const data: KmChartPoint[] = [
    { h: 0, s: 100, band: [100, 100], atRisk: observations.filter((o) => o.entry === 0).length },
    ...km
      .filter((p) => p.t / 60 <= maxHours)
      .map((p) => ({ h: p.t / 60, s: p.survival * 100, band: [p.lower * 100, p.upper * 100] as [number, number], atRisk: p.atRisk })),
  ];
  const last = data[data.length - 1];
  const end = Math.min(maxHours, maxObserved);
  if (last && last.h < end) data.push({ ...last, h: end });
  return data;
}

export function kmMilestone(observations: SurvivalObservation[], minutes: number) {
  return survivalAt(kaplanMeier(observations), minutes, observations);
}

export function pickMaxHours(observations: SurvivalObservation[]): number {
  const maxObserved = Math.max(0, ...observations.map((o) => o.exit)) / 60;
  return maxObserved >= 24 ? 48 : maxObserved >= 6 ? 24 : 6;
}
