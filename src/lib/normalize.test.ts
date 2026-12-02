import { describe, expect, it } from "vitest";
import { date, endpointTemplate, num, normalizeIncludedTokens, normalizeLiquidityEvent, normalizePool, normalizeTokenInfo, stripNetworkPrefix } from "./normalize";

const POOL = {
  id: "solana_GiYYKTf8MSMp4CNDDGCpKZsQoC8tuSZnVUZb5TXkCsTo",
  type: "pool",
  attributes: {
    address: "GiYYKTf8MSMp4CNDDGCpKZsQoC8tuSZnVUZb5TXkCsTo",
    name: "L / SOL",
    pool_created_at: "2026-12-02T00:03:42Z",
    base_token_price_usd: "0.00000204315665874582509427624593698117052460404461816843596520382944",
    quote_token_price_usd: "72.598885808918429044462387100894649297623441828",
    fdv_usd: "4086.313318",
    market_cap_usd: null,
    price_change_percentage: { m5: "0", h1: "-3.5", h24: "12" },
    transactions: { h1: { buys: 1, sells: 0 }, h24: { buys: 10, sells: 4, buyers: 7, sellers: 3 } },
    volume_usd: { m5: "14.34", h1: "14.34", h6: "100", h24: "250.5" },
    reserve_in_usd: "1620.42754605131",
    launchpad_details: { graduation_percentage: 2.29, completed: false, completed_at: null, migrated_destination_pool_address: null },
  },
  relationships: {
    base_token: { data: { id: "solana_6wV87cpUw7AwLJovMVMP3XNJjirFvMSxtQDsv2wJpump", type: "token" } },
    quote_token: { data: { id: "solana_So11111111111111111111111111111111111111112", type: "token" } },
    dex: { data: { id: "pump-fun", type: "dex" } },
  },
};

describe("num/date", () => {
  it("aceita números e strings numéricas", () => {
    expect(num("1.5")).toBe(1.5);
    expect(num(0)).toBe(0);
    expect(num("0")).toBe(0);
  });
  it("devolve null para ausente ou inválido, sem inventar zero", () => {
    for (const v of [null, undefined, "", "abc", NaN, Infinity, {}, "1e999"]) expect(num(v)).toBeNull();
  });
  it("valida datas", () => {
    expect(date("2026-12-02T00:03:42Z")?.toISOString()).toBe("2026-12-02T00:03:42.000Z");
    expect(date("lixo")).toBeNull();
    expect(date(null)).toBeNull();
  });
  it("remove prefixo de rede", () => {
    expect(stripNetworkPrefix("solana_abc")).toBe("abc");
    expect(stripNetworkPrefix(null)).toBeNull();
  });
});

describe("normalizePool", () => {
  it("normaliza um pool pump.fun real", () => {
    const p = normalizePool(POOL)!;
    expect(p.address).toBe("GiYYKTf8MSMp4CNDDGCpKZsQoC8tuSZnVUZb5TXkCsTo");
    expect(p.dexId).toBe("pump-fun");
    expect(p.baseTokenAddress).toBe("6wV87cpUw7AwLJovMVMP3XNJjirFvMSxtQDsv2wJpump");
    expect(p.quoteTokenAddress).toBe("So11111111111111111111111111111111111111112");
    expect(p.reserveUsd).toBeCloseTo(1620.4275, 3);
    expect(p.marketCapUsd).toBeNull();
    expect(p.volume.h24).toBe(250.5);
    expect(p.txs.h24).toEqual({ buys: 10, sells: 4, buyers: 7, sellers: 3 });
    expect(p.priceChange.h1).toBe(-3.5);
    expect(p.launchpad).toEqual({ graduationPercentage: 2.29, completed: false, completedAt: null, migratedTo: null });
  });

  it("lê a composição quando presente e não a inventa quando ausente", () => {
    expect(normalizePool(POOL)!.composition).toBeNull();
    const withComp = normalizePool({
      ...POOL,
      attributes: {
        ...POOL.attributes,
        quote_token_price_usd: "71.44",
        base_token_liquidity_usd: "165836.41",
        quote_token_liquidity_usd: "1372.28",
        base_token_balance: "994732750.36",
        quote_token_balance: "19.21",
      },
    })!;
    expect(withComp.composition).toEqual({
      baseLiquidityUsd: 165836.41,
      quoteLiquidityUsd: 19.21 * 71.44,
      apiQuoteLiquidityUsd: 1372.28,
      baseBalance: 994732750.36,
      quoteBalance: 19.21,
    });
  });

  it("calcula a liquidez verificável pelo saldo, sem confiar no USD da API", () => {
    // caso real (02/12/2026): API reportava US$ 500 mi com 0,059892 USDC no pool
    const p = normalizePool({
      ...POOL,
      attributes: {
        ...POOL.attributes,
        quote_token_price_usd: "1.00096889420893",
        quote_token_liquidity_usd: "500279328",
        quote_token_balance: "0.059892",
      },
    })!;
    expect(p.composition!.quoteLiquidityUsd).toBeCloseTo(0.05995, 4);
    expect(p.composition!.apiQuoteLiquidityUsd).toBe(500279328);
  });

  it("sem saldo ou sem preço, a liquidez verificável fica nula", () => {
    const p = normalizePool({
      ...POOL,
      attributes: { ...POOL.attributes, quote_token_price_usd: null, quote_token_liquidity_usd: "5000", quote_token_balance: "10" },
    })!;
    expect(p.composition!.quoteLiquidityUsd).toBeNull();
    expect(p.composition!.apiQuoteLiquidityUsd).toBe(5000);
  });

  it("mantém null quando blocos inteiros faltam", () => {
    const p = normalizePool({ ...POOL, attributes: { address: POOL.attributes.address } })!;
    expect(p.reserveUsd).toBeNull();
    expect(p.volume).toEqual({ m5: null, h1: null, h6: null, h24: null });
    expect(p.txs.h24.buyers).toBeNull();
    expect(p.launchpad).toBeNull();
    expect(p.poolCreatedAt).toBeNull();
  });

  it("descarta recurso sem DEX ou sem endereço", () => {
    expect(normalizePool({ ...POOL, relationships: {} })).toBeNull();
    expect(normalizePool({ id: "", type: "pool", attributes: {}, relationships: POOL.relationships })).toBeNull();
  });
});

describe("normalizeIncludedTokens", () => {
  it("extrai só recursos do tipo token", () => {
    const tokens = normalizeIncludedTokens([
      { id: "solana_So11111111111111111111111111111111111111112", type: "token", attributes: { address: "So11111111111111111111111111111111111111112", symbol: "SOL", name: "Wrapped SOL", decimals: 9, coingecko_coin_id: "wrapped-solana" } },
      { id: "pump-fun", type: "dex", attributes: { name: "Pump.fun" } },
    ]);
    expect(tokens).toEqual([
      { address: "So11111111111111111111111111111111111111112", symbol: "SOL", name: "Wrapped SOL", decimals: 9, coingeckoCoinId: "wrapped-solana" },
    ]);
    expect(normalizeIncludedTokens(undefined)).toEqual([]);
  });
});

describe("normalizeLiquidityEvent", () => {
  it("normaliza um evento real de retirada", () => {
    const e = normalizeLiquidityEvent({
      id: "solana_476178434_5kyt_30_1796130828",
      type: "liquidity_event",
      attributes: {
        block_timestamp: "2026-12-01T13:13:48Z",
        kind: "remove",
        base_token_amount: "369919626.79705",
        quote_token_amount: "1339.010688864",
        base_token_price_in_usd: "0.00027",
        quote_token_price_in_usd: "73.89",
        volume_in_usd: "198910.70",
        tx_hash: "5kyt",
        tx_from_address: "6Qbi",
      },
    })!;
    expect(e.kind).toBe("remove");
    expect(e.blockTimestamp.toISOString()).toBe("2026-12-01T13:13:48.000Z");
    expect(e.quoteTokenAmount).toBeCloseTo(1339.01, 2);
    expect(e.valueUsd).toBeCloseTo(198910.7, 1);
  });
  it("descarta evento sem data ou tipo", () => {
    expect(normalizeLiquidityEvent({ id: "x", type: "liquidity_event", attributes: { kind: "add" } })).toBeNull();
    expect(normalizeLiquidityEvent({ id: "x", type: "liquidity_event", attributes: { block_timestamp: "2026-12-01T00:00:00Z" } })).toBeNull();
  });
});

describe("normalizeTokenInfo", () => {
  it("lê o desenvolvedor e os sinais de segurança", () => {
    const t = normalizeTokenInfo({
      id: "solana_FagVnjNQhXYEhQbG9sTNwx7cmAKC2egvFssgt6Cgzytq",
      type: "token",
      attributes: {
        address: "FagVnjNQhXYEhQbG9sTNwx7cmAKC2egvFssgt6Cgzytq",
        developer_address: "5Vru1ChQNwU4NUK6iL4jwxfRZpGqRxD3KYPGc9eFgUUf",
        developer_holding_percentage: "0.0",
        gt_score: 47.74,
        holders: { count: 1234 },
        mint_authority: "no",
        freeze_authority: "no",
        is_honeypot: "unknown",
      },
    })!;
    expect(t.developerAddress).toBe("5Vru1ChQNwU4NUK6iL4jwxfRZpGqRxD3KYPGc9eFgUUf");
    expect(t.developerHoldingPercentage).toBe(0);
    expect(t.holdersCount).toBe(1234);
    expect(t.isHoneypot).toBeNull();
  });
  it("campos ausentes ficam nulos", () => {
    const t = normalizeTokenInfo({ id: "solana_FagVnjNQhXYEhQbG9sTNwx7cmAKC2egvFssgt6Cgzytq", type: "token", attributes: {} })!;
    expect(t.address).toBe("FagVnjNQhXYEhQbG9sTNwx7cmAKC2egvFssgt6Cgzytq");
    expect(t.developerAddress).toBeNull();
    expect(t.holdersCount).toBeNull();
  });
});

describe("endpointTemplate", () => {
  it("troca endereços por :addr, inclusive listas", () => {
    expect(
      endpointTemplate(
        "/onchain/networks/solana/pools/multi/So11111111111111111111111111111111111111112,GiYYKTf8MSMp4CNDDGCpKZsQoC8tuSZnVUZb5TXkCsTo",
      ),
    ).toBe("/onchain/networks/solana/pools/multi/:addr");
    expect(endpointTemplate("/onchain/pools/megafilter")).toBe("/onchain/pools/megafilter");
  });
});
