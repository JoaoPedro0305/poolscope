import { describe, expect, it, vi } from "vitest";
import { buildUrl, CoinGeckoError, createCoinGeckoClient, type CallRecord } from "./client";
import { assertSolanaAddress, chunk, onchainApi } from "./onchain";

const KEY = "test-key-should-never-leak";

function fakeClock() {
  let t = 1_000_000;
  return {
    now: () => t,
    sleep: vi.fn(async (ms: number) => {
      t += ms;
    }),
  };
}

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

function setup(responses: Array<() => Response | Promise<Response>>, extra: Partial<Parameters<typeof createCoinGeckoClient>[0]> = {}) {
  const clock = fakeClock();
  const calls: string[] = [];
  const records: CallRecord[] = [];
  let i = 0;
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push(String(url));
    expect((init?.headers as Record<string, string>)["x-cg-pro-api-key"]).toBe(KEY);
    const r = responses[Math.min(i++, responses.length - 1)];
    return r();
  }) as unknown as typeof fetch;
  const client = createCoinGeckoClient({
    apiKey: KEY,
    baseUrl: "https://example.test/api/v3",
    fetchImpl,
    now: clock.now,
    sleep: clock.sleep,
    random: () => 0,
    onCall: (r) => records.push(r),
    ...extra,
  });
  return { client, calls, records, clock, fetchImpl };
}

describe("buildUrl", () => {
  it("ordena a query e descarta valores vazios", () => {
    expect(buildUrl("https://x.test/api/v3/", "/a", { b: 2, a: "1", c: undefined, d: null, e: "" })).toBe(
      "https://x.test/api/v3/a?a=1&b=2",
    );
  });
});

describe("createCoinGeckoClient", () => {
  it("recusa iniciar sem chave", () => {
    expect(() => createCoinGeckoClient({ apiKey: "" })).toThrow(/COINGECKO_API_KEY/);
  });

  it("faz retry em 429 respeitando Retry-After e depois retorna", async () => {
    const { client, clock, records } = setup([
      () => jsonResponse(429, { status: { error_message: "rate" } }, { "retry-after": "2" }),
      () => jsonResponse(200, { ok: true }),
    ]);
    await expect(client.get("/ping", { ttlMs: 0 })).resolves.toEqual({ ok: true });
    expect(clock.sleep).toHaveBeenCalledWith(2000);
    expect(records.map((r) => r.status)).toEqual([429, 200]);
  });

  it("faz retry em 5xx com backoff exponencial e desiste após maxRetries", async () => {
    const { client, clock, fetchImpl } = setup([() => jsonResponse(503, {})], { maxRetries: 2 });
    await expect(client.get("/ping", { ttlMs: 0 })).rejects.toBeInstanceOf(CoinGeckoError);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(clock.sleep.mock.calls.map((c) => c[0])).toEqual([1000, 2000]);
  });

  it("não faz retry em 404 nem em 401 e não vaza a chave", async () => {
    const { client, fetchImpl } = setup([
      () => jsonResponse(401, { status: { error_code: 401, error_message: "plan" } }),
    ]);
    const err = (await client.get("/x", { ttlMs: 0 }).catch((e: unknown) => e)) as CoinGeckoError;
    expect(err).toBeInstanceOf(CoinGeckoError);
    expect(err.status).toBe(401);
    expect(err.isPlanOrAuth).toBe(true);
    expect(err.message).toContain("plan");
    expect(err.message).not.toContain(KEY);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("repete em 408 (timeout do servidor)", async () => {
    const { client, fetchImpl } = setup([
      () => jsonResponse(408, { status: { error_message: "Request timed out" } }),
      () => jsonResponse(200, { ok: 1 }),
    ]);
    await expect(client.get("/x", { ttlMs: 0 })).resolves.toEqual({ ok: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("trata erro de rede como repetível", async () => {
    const { client, fetchImpl } = setup([
      () => {
        throw new TypeError("fetch failed");
      },
      () => jsonResponse(200, { ok: 1 }),
    ]);
    await expect(client.get("/x", { ttlMs: 0 })).resolves.toEqual({ ok: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("usa cache dentro do TTL e refaz depois que expira", async () => {
    const { client, fetchImpl, clock } = setup([() => jsonResponse(200, { v: 1 })]);
    await client.get("/c", { ttlMs: 1000 });
    await client.get("/c", { ttlMs: 1000 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await clock.sleep(1001);
    await client.get("/c", { ttlMs: 1000 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("deduplica requisições idênticas em andamento", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { client, fetchImpl } = setup([
      async () => {
        await gate;
        return jsonResponse(200, { v: 1 });
      },
    ]);
    const a = client.get("/d", { ttlMs: 0 });
    const b = client.get("/d", { ttlMs: 0 });
    release();
    await expect(Promise.all([a, b])).resolves.toEqual([{ v: 1 }, { v: 1 }]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(client.stats().deduped).toBe(1);
  });

  it("espera a janela de 60 s quando o limite por minuto é atingido", async () => {
    const { client, clock } = setup([() => jsonResponse(200, {})], { maxPerMinute: 2 });
    await client.get("/1", { ttlMs: 0 });
    await client.get("/2", { ttlMs: 0 });
    expect(clock.sleep).not.toHaveBeenCalled();
    await client.get("/3", { ttlMs: 0 });
    expect(clock.sleep).toHaveBeenCalledTimes(1);
    expect(clock.sleep.mock.calls[0][0]).toBeGreaterThanOrEqual(60_000);
  });
});

describe("onchain helpers", () => {
  const SOL = "So11111111111111111111111111111111111111112";

  it("valida endereços Solana", () => {
    expect(assertSolanaAddress(SOL)).toBe(SOL);
    expect(() => assertSolanaAddress("0xabc")).toThrow();
    expect(() => assertSolanaAddress("../../etc/passwd")).toThrow();
    expect(() => assertSolanaAddress("O0Il" + "1".repeat(30))).toThrow(); // caracteres fora do base58
  });

  it("divide em lotes", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 3)).toEqual([]);
    expect(() => chunk([1], 0)).toThrow();
  });

  it("monta o caminho correto para pools/multi", async () => {
    const { client, calls } = setup([() => jsonResponse(200, { data: [] })]);
    await onchainApi(client).poolsMulti([SOL, SOL]);
    expect(calls[0]).toContain(`/onchain/networks/solana/pools/multi/${SOL},${SOL}`);
  });
});
