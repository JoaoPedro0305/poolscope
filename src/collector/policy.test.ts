import { describe, expect, it } from "vitest";
import { AMM_DEXES, CURVE_DEXES, ammEntryVerdict, isDrainTrigger, isDue, sampleBucket, tierFor } from "./policy";

const now = new Date("2026-12-05T12:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

describe("listas de DEX", () => {
  it("não se sobrepõem", () => {
    const curves = new Set<string>(CURVE_DEXES);
    expect(AMM_DEXES.filter((d) => curves.has(d))).toEqual([]);
  });
});

describe("sampleBucket", () => {
  it("é determinístico", () => {
    expect(sampleBucket("GiYYKTf8MSMp4CNDDGCpKZsQoC8tuSZnVUZb5TXkCsTo")).toBe(sampleBucket("GiYYKTf8MSMp4CNDDGCpKZsQoC8tuSZnVUZb5TXkCsTo"));
  });
  it("distribui ~1/10 em endereços aleatórios", () => {
    const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    let hits = 0;
    const N = 20000;
    for (let i = 0; i < N; i++) {
      let a = "";
      for (let j = 0; j < 44; j++) a += alphabet[Math.floor(rand() * alphabet.length)];
      if (sampleBucket(a) === 0) hits++;
    }
    expect(hits / N).toBeGreaterThan(0.09);
    expect(hits / N).toBeLessThan(0.11);
  });
});

describe("tierFor", () => {
  const base = { universe: "amm" as const, lastQuoteLiquidityUsd: 25_000, launchpadCompleted: null, now };
  it("pool com menos de 48 h é young", () => {
    expect(tierFor({ ...base, poolCreatedAt: hoursAgo(10) })).toBe("young");
  });
  it("pool mais velho é mature", () => {
    expect(tierFor({ ...base, poolCreatedAt: hoursAgo(72) })).toBe("mature");
  });
  it("liquidez residual vai para cold mesmo se jovem", () => {
    expect(tierFor({ ...base, poolCreatedAt: hoursAgo(1), lastQuoteLiquidityUsd: 100 })).toBe("cold");
  });
  it("liquidez desconhecida não rebaixa o pool", () => {
    expect(tierFor({ ...base, poolCreatedAt: hoursAgo(1), lastQuoteLiquidityUsd: null })).toBe("young");
  });
  it("curva graduada vai para cold", () => {
    expect(tierFor({ ...base, universe: "curve_sample", poolCreatedAt: hoursAgo(1), launchpadCompleted: true })).toBe("cold");
  });
  it("data de criação ausente cai em mature", () => {
    expect(tierFor({ ...base, poolCreatedAt: null })).toBe("mature");
  });
});

describe("ammEntryVerdict", () => {
  const SOL = "So11111111111111111111111111111111111111112";
  it("aceita pool com lado SOL acima do piso", () => {
    expect(ammEntryVerdict({ quoteTokenAddress: SOL, quoteLiquidityUsd: 26_117 })).toBe("ok");
  });
  it("rejeita liquidez fabricada (reserve alto, lado da cotação baixo)", () => {
    // caso real: Makooor/SOL na fluxbeam, reserve US$ 167k, lado SOL US$ 1,4k
    expect(ammEntryVerdict({ quoteTokenAddress: SOL, quoteLiquidityUsd: 1_372 })).toBe("below_floor");
  });
  it("rejeita moeda de cotação fora da lista", () => {
    expect(ammEntryVerdict({ quoteTokenAddress: "GiYYKTf8MSMp4CNDDGCpKZsQoC8tuSZnVUZb5TXkCsTo", quoteLiquidityUsd: 1e6 })).toBe("quote_not_allowed");
    expect(ammEntryVerdict({ quoteTokenAddress: null, quoteLiquidityUsd: 1e6 })).toBe("quote_not_allowed");
  });
  it("rejeita pool desequilibrado mesmo acima do piso", () => {
    // caso real: NPR/SOL na raydium-clmm, 201 SOL (US$ 14,6k) contra reserve de US$ 147,8 mi
    expect(ammEntryVerdict({ quoteTokenAddress: SOL, quoteLiquidityUsd: 14_602, reserveUsd: 147_796_021 })).toBe("imbalanced");
    // caso real legítimo: STONK/SOL, US$ 21,4k de US$ 43k
    expect(ammEntryVerdict({ quoteTokenAddress: SOL, quoteLiquidityUsd: 21_356, reserveUsd: 43_036 })).toBe("ok");
  });
  it("reserve ausente não derruba o pool", () => {
    expect(ammEntryVerdict({ quoteTokenAddress: SOL, quoteLiquidityUsd: 20_000, reserveUsd: null })).toBe("ok");
  });
  it("não aceita pool sem composição", () => {
    expect(ammEntryVerdict({ quoteTokenAddress: SOL, quoteLiquidityUsd: null })).toBe("no_composition");
  });
});

describe("isDrainTrigger", () => {
  it("dispara em queda de 50% ou mais", () => {
    expect(isDrainTrigger(20_000, 10_000)).toBe(true);
    expect(isDrainTrigger(20_000, 10_001)).toBe(false);
  });
  it("ignora pools já pequenos e dados ausentes", () => {
    expect(isDrainTrigger(900, 10)).toBe(false);
    expect(isDrainTrigger(null, 10)).toBe(false);
    expect(isDrainTrigger(20_000, null)).toBe(false);
  });
});

describe("isDue", () => {
  it("sem snapshot anterior está sempre devido", () => {
    expect(isDue("cold", null, now)).toBe(true);
  });
  it("respeita o intervalo de cada nível", () => {
    expect(isDue("young", new Date(now.getTime() - 30 * 60_000), now)).toBe(false);
    expect(isDue("young", new Date(now.getTime() - 60 * 60_000), now)).toBe(true);
    expect(isDue("mature", new Date(now.getTime() - 2 * 3_600_000), now)).toBe(false);
    expect(isDue("mature", new Date(now.getTime() - 3 * 3_600_000), now)).toBe(true);
    expect(isDue("cold", new Date(now.getTime() - 6 * 3_600_000), now)).toBe(false);
    expect(isDue("cold", new Date(now.getTime() - 12 * 3_600_000), now)).toBe(true);
  });
});
