/**
 * Sondagem dos endpoints com a chave real. Responde às dúvidas que a documentação
 * não esclarece (limite do pools/multi, páginas do megafilter, formato de
 * liquidity_events e launchpad_details, profundidade do OHLCV, comportamento
 * com endereços inexistentes).
 *
 * Uso: npm run probe   (lê COINGECKO_API_KEY de .env.local)
 * Saída: resumo no terminal + amostras em probe-output/ (fora do git).
 * Custo: ~40 chamadas.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { CoinGeckoError, coingeckoFromEnv, type JsonApiList, type JsonApiResource } from "../src/lib/coingecko";

try {
  process.loadEnvFile(".env.local");
} catch {
  /* variáveis podem vir do ambiente */
}

const OUT = "probe-output";
mkdirSync(OUT, { recursive: true });
let calls = 0;
const { api } = coingeckoFromEnv((r) => {
  if (!r.cached) calls++;
});

const findings: Record<string, unknown> = {};
const save = (name: string, data: unknown) => writeFileSync(`${OUT}/${name}.json`, JSON.stringify(data, null, 2));
const attr = (r: JsonApiResource, k: string) => (r.attributes as Record<string, unknown>)[k];
const dexOf = (r: JsonApiResource) => r.relationships?.dex?.data?.id ?? "?";

async function step<T>(name: string, fn: () => Promise<T>): Promise<T | undefined> {
  try {
    const v = await fn();
    console.log(`✔ ${name}`);
    return v;
  } catch (e) {
    const msg = e instanceof CoinGeckoError ? `${e.status} ${e.message}` : String(e);
    console.log(`✘ ${name}: ${msg}`);
    findings[name] = { error: msg };
    return undefined;
  }
}

function countBy<T>(items: T[], key: (t: T) => string) {
  return items.reduce<Record<string, number>>((acc, t) => ((acc[key(t)] = (acc[key(t)] ?? 0) + 1), acc), {});
}

async function main() {
  // 1. Autenticação e DEXs
  const dexes = await step("dexes", () => api.dexes(1));
  if (!dexes) throw new Error("Chave não funcionou; abortando.");
  findings.dexes = dexes.data.map((d) => d.id);

  // 2. Megafilter: pools novos com piso de liquidez, por várias páginas
  const mf: JsonApiResource[] = [];
  let mfPages = 0;
  for (let page = 1; page <= 15; page++) {
    const res: JsonApiList | undefined = await step(`megafilter p${page}`, () =>
      api.megafilter({ sort: "pool_created_at_desc", reserve_in_usd_min: 1000, page }),
    );
    if (!res || res.data.length === 0) break;
    mfPages = page;
    mf.push(...res.data);
    if (page === 1) save("megafilter-p1", res);
  }
  findings.megafilter = {
    pagesReturned: mfPages,
    pools: mf.length,
    byDex: countBy(mf, dexOf),
    newest: mf[0] && attr(mf[0], "pool_created_at"),
    oldest: mf.at(-1) && attr(mf.at(-1)!, "pool_created_at"),
  };

  // 3. new_pools: até onde pagina e mix de DEX
  const np: JsonApiResource[] = [];
  for (const page of [1, 10, 11]) {
    const res = await step(`new_pools p${page}`, () => api.newPools(page));
    if (res) np.push(...res.data);
  }
  findings.newPools = { pools: np.length, byDex: countBy(np, dexOf), nullReserve: np.filter((p) => attr(p, "reserve_in_usd") == null).length };

  // 4. Universo maior para testar o limite do pools/multi
  const top: JsonApiResource[] = [];
  for (const page of [1, 2, 3, 4, 5, 6]) {
    const res = await step(`top pools p${page}`, () => api.topPools(page));
    if (res) top.push(...res.data);
  }
  const addrs = [...new Set([...mf, ...top].map((p) => String(attr(p, "address"))))];
  const multi: Record<string, unknown> = {};
  for (const size of [30, 50, 100]) {
    if (addrs.length < size) continue;
    const res = await step(`pools/multi x${size}`, () => api.poolsMulti(addrs.slice(0, size)));
    multi[size] = res ? res.data.length : "erro";
  }
  // endereço válido mas inexistente
  const fake = "1111111111111111111111111111111111111111111";
  const mixed = await step("pools/multi com endereço inexistente", () => api.poolsMulti([addrs[0], fake]));
  multi.withFake = mixed ? mixed.data.map((d) => attr(d, "address")) : "erro";
  findings.poolsMulti = multi;

  const missing = await step("pool inexistente (espera 404)", () => api.pool(fake));
  findings.poolNotFound = missing ? "retornou 200 (!)" : findings["pool inexistente (espera 404)"];

  // 5. Detalhe de um pool pump.fun e de um pool AMM
  const pump = np.find((p) => dexOf(p) === "pump-fun");
  const amm = mf.find((p) => !["pump-fun"].includes(dexOf(p))) ?? top[0];
  if (pump) {
    const d = await step("pool pump-fun (detalhe)", () => api.pool(String(attr(pump, "address")), { composition: true }));
    if (d) {
      save("pool-pumpfun", d);
      findings.pumpFunDetail = {
        launchpad_details: attr(d.data, "launchpad_details"),
        locked_liquidity_percentage: attr(d.data, "locked_liquidity_percentage"),
        reserve_in_usd: attr(d.data, "reserve_in_usd"),
      };
    }
  }
  if (amm) {
    const address = String(attr(amm, "address"));
    const d = await step("pool AMM (detalhe)", () => api.pool(address, { composition: true }));
    if (d) {
      save("pool-amm", d);
      findings.ammDetail = {
        dex: dexOf(amm),
        keys: Object.keys(d.data.attributes),
        launchpad_details: attr(d.data, "launchpad_details"),
        locked_liquidity_percentage: attr(d.data, "locked_liquidity_percentage"),
      };
    }

    // 6. Liquidity events
    const le = await step("liquidity_events", () => api.liquidityEvents(address));
    if (le) {
      save("liquidity-events", le);
      findings.liquidityEvents = { count: le.data?.length, sample: le.data?.[0], meta: (le as unknown as { meta?: unknown }).meta };
    }

    // 7. Trades
    const tr = await step("trades", () => api.poolTrades(address));
    if (tr) findings.trades = { count: tr.data.length, sampleKeys: tr.data[0] && Object.keys(tr.data[0].attributes) };
  }

  // 8. OHLCV diário de um pool mais antigo (o mais velho do top)
  const oldest = [...top].sort((a, b) => String(attr(a, "pool_created_at")).localeCompare(String(attr(b, "pool_created_at"))))[0];
  if (oldest) {
    const o = await step("ohlcv day (pool antigo)", () => api.poolOhlcv(String(attr(oldest, "address")), "day"));
    const list = o?.data.attributes.ohlcv_list ?? [];
    findings.ohlcv = {
      pool: attr(oldest, "name"),
      createdAt: attr(oldest, "pool_created_at"),
      candles: list.length,
      first: list.at(-1) && new Date(list.at(-1)![0] * 1000).toISOString(),
      last: list[0] && new Date(list[0][0] * 1000).toISOString(),
    };
  }

  // 9. Token info (segurança/holders) do token base do pool pump.fun
  const baseToken = pump?.relationships?.base_token?.data?.id?.replace(/^solana_/, "");
  if (baseToken) {
    const ti = await step("token info", () => api.tokenInfo(baseToken));
    if (ti) {
      save("token-info", ti);
      findings.tokenInfoKeys = Object.keys(ti.data.attributes);
    }
    const th = await step("top holders", () => api.topHolders(baseToken));
    if (th) save("top-holders", th);
  }

  findings.callsUsed = calls;
  save("findings", findings);
  console.log("\n" + JSON.stringify(findings, null, 2));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
