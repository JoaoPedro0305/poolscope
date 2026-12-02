import { describe, expect, it } from "vitest";
import {
  calculateLiquidityChange,
  calculateLiquidityChangeOverWindow,
  calculateLiquidityDecay,
  calculateLiquidityRetention,
  calculatePoolAge,
  calculateSurvivalRate,
  calculateVolumeLiquidityRatio,
  classifyPoolActivity,
  classifyPoolStateAt,
  comparePools,
  findSnapshotNear,
  stateAtHorizon,
  wilsonInterval,
  WINDOWS,
  type PoolMeta,
  type Snapshot,
} from "./index";

const H = 3_600_000;
const D = 24 * H;
const NOW = new Date("2026-12-10T12:00:00Z");
const at = (msAgo: number) => new Date(NOW.getTime() - msAgo);

function snap(msAgo: number, quoteBalance: number | null, extra: Partial<Snapshot> = {}): Snapshot {
  return {
    observedAt: at(msAgo),
    quoteBalance,
    quoteLiquidityUsd: quoteBalance === null ? null : quoteBalance * 70,
    reserveUsd: quoteBalance === null ? null : quoteBalance * 140,
    volumeH24Usd: 10_000,
    buysH24: 50,
    sellsH24: 40,
    ...extra,
  };
}

function expectFail(r: { ok: boolean; reason?: string }, reason: string) {
  expect(r.ok).toBe(false);
  expect((r as { reason: string }).reason).toBe(reason);
}

describe("calculateLiquidityChange", () => {
  it("calcula variação percentual", () => {
    expect(calculateLiquidityChange(80, 100)).toEqual({ ok: true, value: -20 });
    expect(calculateLiquidityChange(150, 100)).toEqual({ ok: true, value: 50 });
  });
  it("trata ausência, base zero e valores inválidos", () => {
    expectFail(calculateLiquidityChange(null, 100), "missing");
    expectFail(calculateLiquidityChange(10, 0), "zero_base");
    expectFail(calculateLiquidityChange(NaN, 100), "invalid");
    expectFail(calculateLiquidityChange(-1, 100), "invalid");
    expectFail(calculateLiquidityChange(10, Infinity), "invalid");
  });
});

describe("calculateLiquidityRetention", () => {
  it("calcula retenção sobre o inicial", () => {
    expect(calculateLiquidityRetention(50, 200)).toEqual({ ok: true, value: 25 });
    expect(calculateLiquidityRetention(0, 200)).toEqual({ ok: true, value: 0 });
  });
  it("não divide por zero nem inventa inicial", () => {
    expectFail(calculateLiquidityRetention(50, 0), "zero_base");
    expectFail(calculateLiquidityRetention(50, null), "missing");
  });
});

describe("findSnapshotNear", () => {
  const snaps = [snap(10 * H, 1), snap(5 * H, 2), snap(1 * H, 3)];
  it("escolhe o mais próximo dentro da tolerância", () => {
    expect(findSnapshotNear(snaps, at(4.5 * H), H)?.quoteBalance).toBe(2);
  });
  it("devolve null fora da tolerância", () => {
    expect(findSnapshotNear(snaps, at(7.5 * H), H)).toBeNull();
  });
});

describe("calculateLiquidityChangeOverWindow", () => {
  it("mede a variação de 24 h e informa a janela", () => {
    const r = calculateLiquidityChangeOverWindow([snap(25 * H, 200), snap(12 * H, 150), snap(1 * H, 100)], WINDOWS.h24, NOW);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.percent).toBe(-50);
      expect(r.value.windowMs).toBe(D);
      expect(r.value.metric).toBe("quoteBalance");
    }
  });
  it("recusa dados desatualizados", () => {
    expectFail(calculateLiquidityChangeOverWindow([snap(40 * H, 200), snap(10 * H, 100)], WINDOWS.h24, NOW), "stale");
  });
  it("recusa quando não há observação no início da janela", () => {
    expectFail(calculateLiquidityChangeOverWindow([snap(3 * H, 200), snap(1 * H, 100)], WINDOWS.h24, NOW), "insufficient_history");
    expectFail(calculateLiquidityChangeOverWindow([], WINDOWS.h24, NOW), "insufficient_history");
  });
  it("usa o saldo em unidades: queda do preço do SOL não vira perda de liquidez", () => {
    const r = calculateLiquidityChangeOverWindow(
      [snap(24 * H, 100, { quoteLiquidityUsd: 7_000 }), snap(0, 100, { quoteLiquidityUsd: 5_000 })],
      WINDOWS.h24,
      NOW,
    );
    expect(r.ok && r.value.percent).toBe(0);
    const usd = calculateLiquidityChangeOverWindow(
      [snap(24 * H, 100, { quoteLiquidityUsd: 7_000 }), snap(0, 100, { quoteLiquidityUsd: 5_000 })],
      WINDOWS.h24,
      NOW,
      { metric: "quoteLiquidityUsd" },
    );
    expect(usd.ok && Math.round(usd.value.percent)).toBe(-29);
  });
});

describe("calculateLiquidityDecay", () => {
  it("recupera uma queda exponencial conhecida (−10%/dia)", () => {
    const snaps = Array.from({ length: 8 }, (_, i) => snap((7 - i) * D, 1000 * 0.9 ** i));
    const r = calculateLiquidityDecay(snaps, WINDOWS.d7 + H, NOW);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.percentPerDay).toBeCloseTo(-10, 6);
      expect(r.value.r2).toBeCloseTo(1, 6);
      expect(r.value.points).toBe(8);
    }
  });
  it("exige pelo menos 3 pontos positivos cobrindo a janela", () => {
    expectFail(calculateLiquidityDecay([snap(2 * D, 100), snap(1 * D, 90)], WINDOWS.d7, NOW), "insufficient_history");
    expectFail(calculateLiquidityDecay([snap(3 * H, 100), snap(2 * H, 90), snap(1 * H, 80)], WINDOWS.d7, NOW), "insufficient_history");
  });
  it("ignora observações sem dado ou zeradas no ajuste", () => {
    const r = calculateLiquidityDecay([snap(6 * D, 100), snap(4 * D, null), snap(3 * D, 100), snap(2 * D, 0), snap(0, 100)], WINDOWS.d7, NOW);
    expect(r.ok && r.value.points).toBe(3);
    expect(r.ok && r.value.percentPerDay).toBeCloseTo(0, 9);
  });
});

describe("calculateVolumeLiquidityRatio", () => {
  it("divide volume pela liquidez verificável", () => {
    expect(calculateVolumeLiquidityRatio(50_000, 25_000)).toEqual({ ok: true, value: 2 });
  });
  it("trata liquidez zero, residual e dados ausentes", () => {
    expectFail(calculateVolumeLiquidityRatio(100, 0), "zero_base");
    // caso real: pool drenado a centavos produzia 4,7 × 10¹⁴×
    expectFail(calculateVolumeLiquidityRatio(5_000_000, 0.01), "zero_base");
    expectFail(calculateVolumeLiquidityRatio(5_000, 249), "zero_base");
    expect(calculateVolumeLiquidityRatio(500, 250)).toEqual({ ok: true, value: 2 });
    expectFail(calculateVolumeLiquidityRatio(null, 100), "missing");
    expectFail(calculateVolumeLiquidityRatio(-5, 100), "invalid");
  });
});

describe("calculatePoolAge", () => {
  it("calcula idade em horas e dias", () => {
    const r = calculatePoolAge(at(36 * H), NOW);
    expect(r.ok && r.value.hours).toBe(36);
    expect(r.ok && r.value.days).toBe(1.5);
  });
  it("recusa data futura e ausente", () => {
    expectFail(calculatePoolAge(new Date(NOW.getTime() + D), NOW), "invalid");
    expectFail(calculatePoolAge(null, NOW), "missing");
  });
});

describe("classifyPoolStateAt", () => {
  const pool: PoolMeta = {
    address: "x",
    poolCreatedAt: at(10 * D),
    initialQuoteBalance: 200,
    initialQuoteLiquidityUsd: 14_000,
    unavailableAt: null,
    launchpadCompleted: null,
    launchpadCompletedAt: null,
  };
  const T = at(3 * D);
  const tol = 6 * H;

  it("ACTIVE com liquidez e transações", () => {
    expect(classifyPoolStateAt(pool, [snap(3 * D, 150)], T, tol).state).toBe("ACTIVE");
  });
  it("DORMANT com liquidez e zero transações", () => {
    expect(classifyPoolStateAt(pool, [snap(3 * D, 150, { buysH24: 0, sellsH24: 0 })], T, tol).state).toBe("DORMANT");
  });
  it("DRAINED por valor absoluto residual", () => {
    const r = classifyPoolStateAt(pool, [snap(3 * D, 3, { quoteLiquidityUsd: 210 })], T, tol);
    expect(r.state).toBe("DRAINED");
    expect(r.evidence).toContain("quote side $");
  });
  it("DRAINED por retenção abaixo de 5%", () => {
    expect(classifyPoolStateAt(pool, [snap(3 * D, 8, { quoteLiquidityUsd: 560 })], T, tol).state).toBe("DRAINED");
  });
  it("UNKNOWN sem observação: ausência não é morte", () => {
    expect(classifyPoolStateAt(pool, [snap(1 * D, 150)], T, tol).state).toBe("UNKNOWN");
  });
  it("UNAVAILABLE só com indisponibilidade confirmada antes do instante", () => {
    expect(classifyPoolStateAt({ ...pool, unavailableAt: at(4 * D) }, [], T, tol).state).toBe("UNAVAILABLE");
    expect(classifyPoolStateAt({ ...pool, unavailableAt: at(1 * D) }, [], T, tol).state).toBe("UNKNOWN");
  });
  it("MIGRATED quando a curva foi concluída", () => {
    expect(classifyPoolStateAt({ ...pool, launchpadCompleted: true, launchpadCompletedAt: at(5 * D) }, [], T, tol).state).toBe("MIGRATED");
  });
});

describe("stateAtHorizon", () => {
  const pool: PoolMeta = {
    address: "x",
    poolCreatedAt: at(3 * D),
    initialQuoteBalance: 100,
    initialQuoteLiquidityUsd: 7_000,
    unavailableAt: null,
    launchpadCompleted: null,
    launchpadCompletedAt: null,
  };
  it("horizonte futuro é NOT_REACHED, não morte", () => {
    expect(stateAtHorizon(pool, [], 7 * D, NOW).state).toBe("NOT_REACHED");
  });
  it("avalia o snapshot perto de criação + 24 h", () => {
    expect(stateAtHorizon(pool, [snap(2 * D + H, 90)], D, NOW).state).toBe("ACTIVE");
  });
});

describe("calculateSurvivalRate", () => {
  it("exclui UNKNOWN, NOT_REACHED e MIGRATED do denominador", () => {
    const states = [
      ...Array(6).fill({ state: "ACTIVE" }),
      ...Array(2).fill({ state: "DRAINED" }),
      { state: "DORMANT" },
      { state: "UNAVAILABLE" },
      { state: "UNKNOWN" },
      { state: "MIGRATED" },
      { state: "NOT_REACHED" },
    ] as const;
    const r = calculateSurvivalRate([...states]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.cohortSize).toBe(13);
      expect(r.value.evaluable).toBe(10);
      expect(r.value.survivalRate).toBe(0.6);
      expect(r.value.ci95[0]).toBeLessThan(0.6);
      expect(r.value.ci95[1]).toBeGreaterThan(0.6);
    }
  });
  it("coorte vazia ou sem avaliáveis não gera taxa", () => {
    expectFail(calculateSurvivalRate([]), "missing");
    expectFail(calculateSurvivalRate([{ state: "UNKNOWN" }, { state: "NOT_REACHED" }]), "insufficient_history");
  });
  it("intervalo de Wilson conhecido", () => {
    const [lo, hi] = wilsonInterval(50, 100);
    expect(lo).toBeCloseTo(0.4038, 3);
    expect(hi).toBeCloseTo(0.5962, 3);
  });
});

describe("classifyPoolActivity", () => {
  it("rotula com evidência e janela", () => {
    const labels = classifyPoolActivity(
      [snap(24 * H, 100), snap(12 * H, 98), snap(0, 104, { volumeH24Usd: 20_000, buysH24: 3, sellsH24: 2 })],
      NOW,
    );
    const byLabel = Object.fromEntries(labels.map((l) => [l.label, l.evidence]));
    expect(byLabel.STABLE_LIQUIDITY).toContain("24h");
    expect(byLabel.LOW_ACTIVITY).toBe("5 trades in 24h");
    // 20.000 / (104 × 70 = 7.280) = 2,7× ≥ 2
    expect(byLabel.HIGH_ACTIVITY).toBe("24h volume is 2.7× verifiable liquidity");
  });
  it("detecta deterioração forte e consistente", () => {
    const snaps = Array.from({ length: 8 }, (_, i) => snap((7 - i) * D, 1000 * 0.6 ** i));
    const labels = classifyPoolActivity(snaps, NOW).map((l) => l.label);
    expect(labels).toContain("HIGH_LIQUIDITY_DECAY");
    expect(labels).toContain("DECLINING_LIQUIDITY");
  });
  it("sem histórico: INSUFFICIENT_DATA, sem rótulos inventados", () => {
    expect(classifyPoolActivity([], NOW)).toEqual([{ label: "INSUFFICIENT_DATA", evidence: "no readings collected yet" }]);
    const labels = classifyPoolActivity([snap(0, 100)], NOW).map((l) => l.label);
    expect(labels).toContain("INSUFFICIENT_DATA");
    expect(labels).not.toContain("STABLE_LIQUIDITY");
  });
});

describe("comparePools", () => {
  it("ranqueia por métrica e deixa ausentes como null", () => {
    const base = { name: null, dexId: "pumpswap", ageDays: 1, volumeH24Usd: 1, change24hPct: 0, vlr: 1 };
    const r = comparePools([
      { ...base, address: "a", quoteLiquidityUsd: 10, retentionPct: 50 },
      { ...base, address: "b", quoteLiquidityUsd: 30, retentionPct: null },
      { ...base, address: "c", quoteLiquidityUsd: 20, retentionPct: 80 },
    ]);
    expect(r.ranks.b.quoteLiquidityUsd).toBe(1);
    expect(r.ranks.a.quoteLiquidityUsd).toBe(3);
    expect(r.ranks.b.retentionPct).toBeNull();
    expect(r.ranks.c.retentionPct).toBe(1);
  });
});
