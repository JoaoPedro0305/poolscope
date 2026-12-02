import { describe, expect, it } from "vitest";
import { kaplanMeier, survivalAt, type SurvivalObservation } from "./kaplan-meier";

describe("kaplanMeier", () => {
  it("sem censura nem entrada atrasada equivale à proporção empírica", () => {
    const obs: SurvivalObservation[] = [1, 2, 3, 4].map((t) => ({ entry: 0, exit: t, event: true }));
    const km = kaplanMeier(obs);
    expect(km.map((p) => p.survival)).toEqual([0.75, 0.5, 0.25, 0]);
    expect(km.map((p) => p.atRisk)).toEqual([4, 3, 2, 1]);
  });

  it("caso clássico com censura (exemplo de livro)", () => {
    // tempos: 6*, 6, 6, 6, 7, 9*, 10*, 10, 11*, 13 (n = 10)
    const data: [number, boolean][] = [
      [6, true], [6, true], [6, true], [6, false], [7, true], [9, false], [10, true], [10, false], [11, false], [13, true],
    ];
    const km = kaplanMeier(data.map(([t, e]) => ({ entry: 0, exit: t, event: e })));
    // S(6) = 7/10; S(7) = 0.7 × 5/6; S(10) = S(7) × 3/4; S(13) = S(10) × 0/1
    expect(km[0].survival).toBeCloseTo(0.7, 10);
    expect(km[1].survival).toBeCloseTo(0.7 * (5 / 6), 10);
    expect(km[2].survival).toBeCloseTo(0.7 * (5 / 6) * (3 / 4), 10);
    expect(km[3].survival).toBe(0);
  });

  it("entrada atrasada: pool só conta em risco depois de observado", () => {
    // A entra em 0 e tem evento em 5; B só é observado a partir de 10 e é censurado em 20.
    const obs: SurvivalObservation[] = [
      { entry: 0, exit: 5, event: true },
      { entry: 10, exit: 20, event: false },
    ];
    const km = kaplanMeier(obs);
    // Em t = 5 só A estava em risco: S cai para 0. Sem entrada atrasada daria 0,5.
    expect(km).toHaveLength(1);
    expect(km[0].atRisk).toBe(1);
    expect(km[0].survival).toBe(0);
  });

  it("intervalo de confiança contém a estimativa", () => {
    const obs: SurvivalObservation[] = Array.from({ length: 40 }, (_, i) => ({ entry: 0, exit: i + 1, event: i % 3 === 0 }));
    for (const p of kaplanMeier(obs)) {
      expect(p.lower).toBeLessThanOrEqual(p.survival + 1e-12);
      expect(p.upper).toBeGreaterThanOrEqual(p.survival - 1e-12);
    }
  });

  it("descarta observações inválidas", () => {
    const km = kaplanMeier([
      { entry: 5, exit: 5, event: true },
      { entry: -1, exit: 3, event: true },
      { entry: 0, exit: NaN, event: true },
    ]);
    expect(km).toEqual([]);
  });
});

describe("survivalAt", () => {
  const obs: SurvivalObservation[] = [
    { entry: 0, exit: 10, event: true },
    { entry: 0, exit: 30, event: false },
    { entry: 0, exit: 50, event: true },
  ];
  const km = kaplanMeier(obs);
  it("lê a função escada", () => {
    expect(survivalAt(km, 5, obs)?.survival).toBe(1);
    expect(survivalAt(km, 20, obs)?.survival).toBeCloseTo(2 / 3, 10);
    expect(survivalAt(km, 60, obs)?.survival).toBe(0);
  });
  it("informa quantos estavam em risco no instante", () => {
    expect(survivalAt(km, 20, obs)?.atRisk).toBe(2);
  });
  it("null quando ninguém foi observado antes do instante", () => {
    expect(survivalAt(km, 5, [{ entry: 10, exit: 20, event: false }])).toBeNull();
  });
});
