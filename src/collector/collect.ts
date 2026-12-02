/**
 * Uma rodada de coleta: descoberta (pools AMM novos + amostra de curvas) e
 * snapshots dos pools devidos. Idempotente: pode ser executada a cada ~10 min.
 *
 * Toda observação gravada vem de pools/multi com include_composition, para que o
 * lado da moeda de cotação (liquidez verificável) esteja sempre disponível.
 */
import type postgres from "postgres";
import { CoinGeckoError, chunk, type CallRecord, type OnchainApi } from "@/lib/coingecko";
import {
  endpointTemplate,
  normalizeIncludedTokens,
  normalizeLiquidityEvent,
  normalizePool,
  normalizeTokenInfo,
  type NormalizedPool,
  type NormalizedToken,
} from "@/lib/normalize";
import {
  AMM_DEXES,
  AMM_MIN_RESERVE_USD,
  CURVE_DEXES,
  EVENTS_MAX_PER_RUN,
  FULL_RESOLUTION_DAYS,
  MISSING_STREAK_CHECK,
  SNAPSHOT_INTERVAL_MIN,
  ammEntryVerdict,
  inCurveSample,
  isDrainTrigger,
  tierFor,
  type EntryVerdict,
  type Universe,
} from "./policy";

export interface CollectOptions {
  discoverMaxPages?: number;
  /** Só considera pools AMM criados nas últimas N horas na descoberta. */
  discoverLookbackHours?: number;
  snapshotMaxPools?: number;
  log?: (msg: string) => void;
}

interface RunState {
  id: number;
  calls: CallRecord[];
  errors: string[];
  poolsSeen: number;
  poolsNew: number;
  entryVerdicts?: Record<string, number>;
  /** Tokens vindos do bloco `included` das respostas (símbolo, nome, decimais). */
  tokens: Map<string, NormalizedToken>;
}

function collectTokens(run: RunState, included: Parameters<typeof normalizeIncludedTokens>[0]) {
  for (const t of normalizeIncludedTokens(included)) run.tokens.set(t.address, t);
}

async function upsertTokenDetails(sql: postgres.Sql, tokens: NormalizedToken[]) {
  for (const b of chunk(tokens, 500)) {
    const rows = b.map((t) => ({
      address: t.address,
      symbol: t.symbol,
      name: t.name,
      decimals: t.decimals,
      coingecko_coin_id: t.coingeckoCoinId,
    }));
    await sql`
      insert into tokens ${sql(rows)}
      on conflict (address) do update set
        symbol = coalesce(excluded.symbol, tokens.symbol),
        name = coalesce(excluded.name, tokens.name),
        decimals = coalesce(excluded.decimals, tokens.decimals),
        coingecko_coin_id = coalesce(excluded.coingecko_coin_id, tokens.coingecko_coin_id),
        updated_at = now()`;
  }
}

const isPool = (p: NormalizedPool | null): p is NormalizedPool => !!p;

function snapshotRow(p: NormalizedPool, observedAt: Date, source: string, runId: number) {
  return {
    pool_address: p.address,
    observed_at: observedAt,
    reserve_usd: p.reserveUsd,
    base_liquidity_usd: p.composition?.baseLiquidityUsd ?? null,
    quote_liquidity_usd: p.composition?.quoteLiquidityUsd ?? null,
    api_quote_liquidity_usd: p.composition?.apiQuoteLiquidityUsd ?? null,
    base_balance: p.composition?.baseBalance ?? null,
    quote_balance: p.composition?.quoteBalance ?? null,
    quote_price_usd: p.quoteTokenPriceUsd,
    base_price_usd: p.baseTokenPriceUsd,
    fdv_usd: p.fdvUsd,
    market_cap_usd: p.marketCapUsd,
    volume_m5_usd: p.volume.m5,
    volume_h1_usd: p.volume.h1,
    volume_h6_usd: p.volume.h6,
    volume_h24_usd: p.volume.h24,
    buys_h1: p.txs.h1.buys,
    sells_h1: p.txs.h1.sells,
    buys_h24: p.txs.h24.buys,
    sells_h24: p.txs.h24.sells,
    buyers_h24: p.txs.h24.buyers,
    sellers_h24: p.txs.h24.sellers,
    price_change_h1: p.priceChange.h1,
    price_change_h24: p.priceChange.h24,
    graduation_percentage: p.launchpad?.graduationPercentage ?? null,
    source,
    run_id: runId,
  };
}

/** Busca pools com composição, em lotes de 50. Endereços ausentes simplesmente não voltam. */
async function fetchMulti(api: OnchainApi, addresses: string[], run: RunState): Promise<NormalizedPool[]> {
  const out: NormalizedPool[] = [];
  for (const group of chunk(chunk(addresses, 50), 5)) {
    const results = await Promise.allSettled(group.map((b) => api.poolsMulti(b)));
    results.forEach((r) => {
      if (r.status === "fulfilled") {
        out.push(...r.value.data.map(normalizePool).filter(isPool));
        collectTokens(run, r.value.included);
      } else run.errors.push(`multi: ${String(r.reason).slice(0, 200)}`);
    });
  }
  return out;
}

async function ensureTokens(sql: postgres.Sql, pools: NormalizedPool[]) {
  const addrs = [...new Set(pools.flatMap((p) => [p.baseTokenAddress, p.quoteTokenAddress]).filter((a): a is string => !!a))];
  if (!addrs.length) return;
  await sql`insert into tokens ${sql(addrs.map((address) => ({ address })))} on conflict (address) do nothing`;
}

async function insertNewPools(
  sql: postgres.Sql,
  pools: NormalizedPool[],
  universe: Universe,
  now: Date,
  runId: number,
  migratedFrom?: Map<string, string>,
): Promise<number> {
  if (!pools.length) return 0;
  await ensureTokens(sql, pools);
  const rows = pools.map((p) => {
    const quoteLiq = p.composition?.quoteLiquidityUsd ?? null;
    return {
      address: p.address,
      name: p.name,
      dex_id: p.dexId,
      base_token_address: p.baseTokenAddress,
      quote_token_address: p.quoteTokenAddress,
      pool_created_at: p.poolCreatedAt,
      universe,
      first_seen_at: now,
      initial_reserve_usd: p.reserveUsd,
      initial_quote_liquidity_usd: quoteLiq,
      initial_quote_balance: p.composition?.quoteBalance ?? null,
      initial_observed_at: p.reserveUsd === null && quoteLiq === null ? null : now,
      last_reserve_usd: p.reserveUsd,
      last_quote_liquidity_usd: quoteLiq,
      launchpad_completed: p.launchpad?.completed ?? null,
      launchpad_completed_at: p.launchpad?.completedAt ?? null,
      migrated_to_pool: p.launchpad?.migratedTo ?? null,
      migrated_from_pool: migratedFrom?.get(p.address) ?? null,
      tier: tierFor({
        universe,
        poolCreatedAt: p.poolCreatedAt,
        lastQuoteLiquidityUsd: quoteLiq,
        launchpadCompleted: p.launchpad?.completed ?? null,
        now,
      }),
      last_seen_at: now,
    };
  });
  const inserted = await sql<{ address: string }[]>`
    insert into pools ${sql(rows)}
    on conflict (address) do nothing
    returning address`;
  const fresh = new Set(inserted.map((r) => r.address));
  const snaps = pools.filter((p) => fresh.has(p.address)).map((p) => snapshotRow(p, now, "pools/multi", runId));
  if (snaps.length) await sql`insert into pool_snapshots ${sql(snaps)} on conflict do nothing`;
  return fresh.size;
}

async function discover(sql: postgres.Sql, api: OnchainApi, run: RunState, opts: Required<CollectOptions>, now: Date) {
  // A. Candidatos AMM via megafilter (pré-filtro por reserve_in_usd)
  const cutoff = now.getTime() - opts.discoverLookbackHours * 3_600_000;
  const known = new Set(
    (
      await sql<{ address: string }[]>`
        select address from pools where pool_created_at >= ${new Date(cutoff - 3_600_000)}`
    ).map((r) => r.address),
  );
  const candidates: string[] = [];
  for (let page = 1; page <= opts.discoverMaxPages; page++) {
    // pool_created_hour_max deixa a consulta ~7× mais rápida no servidor (medido em
    // scripts/probe-megafilter-timing.mts); sem ele, 36% das rodadas tinham 408.
    const res = await api.megafilter({
      dexes: AMM_DEXES.join(","),
      sort: "pool_created_at_desc",
      reserve_in_usd_min: AMM_MIN_RESERVE_USD,
      pool_created_hour_max: Math.ceil(opts.discoverLookbackHours),
      page,
    });
    const pools = res.data.map(normalizePool).filter(isPool);
    run.poolsSeen += pools.length;
    const fresh = pools.filter((p) => !known.has(p.address) && (!p.poolCreatedAt || p.poolCreatedAt.getTime() >= cutoff));
    candidates.push(...fresh.map((p) => p.address));
    const reachedCutoff = pools.some((p) => p.poolCreatedAt && p.poolCreatedAt.getTime() < cutoff);
    if (pools.length < 20 || reachedCutoff || fresh.length === 0) break;
  }

  // Critério real: composição atual, lado da cotação verificável
  const verified = await fetchMulti(api, [...new Set(candidates)], run);
  const verdicts: Record<EntryVerdict | "not_returned", number> = {
    ok: 0,
    quote_not_allowed: 0,
    no_composition: 0,
    below_floor: 0,
    imbalanced: 0,
    not_returned: candidates.length - verified.length,
  };
  const accepted = verified.filter((p) => {
    const v = ammEntryVerdict({
      quoteTokenAddress: p.quoteTokenAddress,
      quoteLiquidityUsd: p.composition?.quoteLiquidityUsd ?? null,
      reserveUsd: p.reserveUsd,
    });
    verdicts[v]++;
    return v === "ok";
  });
  run.entryVerdicts = verdicts;
  run.poolsNew += await insertNewPools(sql, accepted, "amm", now, run.id);

  // B. Amostra sistemática de curvas de launchpad (página mais recente)
  const curves = await api.megafilter({ dexes: CURVE_DEXES.join(","), sort: "pool_created_at_desc", pool_created_hour_max: 1, page: 1 });
  run.poolsSeen += curves.data.length;
  const sampledAddrs = curves.data
    .map(normalizePool)
    .filter(isPool)
    .filter((p) => inCurveSample(p.address))
    .map((p) => p.address);
  const sampled = sampledAddrs.length ? await fetchMulti(api, sampledAddrs, run) : [];
  run.poolsNew += await insertNewPools(sql, sampled, "curve_sample", now, run.id);

  opts.log(
    `descoberta: ${candidates.length} candidatos AMM → ${accepted.length} aceitos ` +
      `(abaixo do piso: ${verdicts.below_floor}, desequilibrados: ${verdicts.imbalanced}, ` +
      `cotação fora da lista: ${verdicts.quote_not_allowed}, ` +
      `sem composição: ${verdicts.no_composition}, não retornados: ${verdicts.not_returned}); ` +
      `${sampled.length} curvas amostradas`,
  );
}

interface DueRow {
  address: string;
  universe: Universe;
  missing_streak: number;
  last_quote_liquidity_usd: number | null;
}

/**
 * Busca liquidity_events dos pools que acabaram de drenar, para separar retirada
 * pelo LP de esvaziamento por vendas. DEXs sem eventos respondem 400 "not tracked":
 * isso não é erro de coleta.
 */
async function fetchDrainEvents(sql: postgres.Sql, api: OnchainApi, run: RunState, addresses: string[], log: (m: string) => void) {
  let stored = 0;
  let untracked = 0;
  for (const address of addresses.slice(0, EVENTS_MAX_PER_RUN)) {
    try {
      const res = await api.liquidityEvents(address);
      const rows = res.data
        .map(normalizeLiquidityEvent)
        .filter((e): e is NonNullable<typeof e> => !!e)
        .map((e) => ({
          id: e.id,
          pool_address: address,
          block_timestamp: e.blockTimestamp,
          kind: e.kind,
          base_token_amount: e.baseTokenAmount,
          quote_token_amount: e.quoteTokenAmount,
          base_price_usd: e.basePriceUsd,
          quote_price_usd: e.quotePriceUsd,
          value_usd: e.valueUsd,
          tx_hash: e.txHash,
          from_address: e.fromAddress,
        }));
      if (rows.length) {
        const r = await sql`insert into liquidity_events ${sql(rows)} on conflict (id) do nothing`;
        stored += r.count;
      }
      await sql`update pools set events_checked_at = now(), events_untracked = false where address = ${address}`;
    } catch (e) {
      if (e instanceof CoinGeckoError && e.status === 400 && /not tracked/i.test(e.message)) {
        untracked++;
        await sql`update pools set events_checked_at = now(), events_untracked = true where address = ${address}`;
      } else run.errors.push(`liquidity_events ${address}: ${String(e).slice(0, 200)}`);
    }
  }
  log(`eventos de liquidez: ${addresses.length} pools drenando, ${stored} eventos gravados, ${untracked} em DEX sem eventos`);
}

async function snapshots(sql: postgres.Sql, api: OnchainApi, run: RunState, opts: Required<CollectOptions>, now: Date) {
  const due = await sql<DueRow[]>`
    select address, universe, missing_streak, last_quote_liquidity_usd from pools
    where unavailable_at is null and excluded_reason is null and (
      last_seen_at is null
      or (tier = 'young'  and last_seen_at <= ${new Date(now.getTime() - SNAPSHOT_INTERVAL_MIN.young * 60_000)})
      or (tier = 'mature' and last_seen_at <= ${new Date(now.getTime() - SNAPSHOT_INTERVAL_MIN.mature * 60_000)})
      or (tier = 'cold'   and last_seen_at <= ${new Date(now.getTime() - SNAPSHOT_INTERVAL_MIN.cold * 60_000)})
    )
    order by last_seen_at asc nulls first
    limit ${opts.snapshotMaxPools}`;
  if (!due.length) {
    opts.log("snapshots: nenhum pool devido");
    return;
  }
  const byAddr = new Map(due.map((d) => [d.address, d]));

  // Lotes que falham não contam como ausência dos pools.
  const returned: NormalizedPool[] = [];
  for (const group of chunk(chunk(due.map((d) => d.address), 50), 5)) {
    const results = await Promise.allSettled(group.map((b) => api.poolsMulti(b)));
    results.forEach((r, i) => {
      if (r.status === "fulfilled") {
        returned.push(...r.value.data.map(normalizePool).filter(isPool));
        collectTokens(run, r.value.included);
      } else {
        run.errors.push(`multi: ${String(r.reason).slice(0, 200)}`);
        for (const a of group[i]) byAddr.delete(a);
      }
    });
  }

  const seen = new Set(returned.map((p) => p.address));
  if (returned.length) {
    await sql`insert into pool_snapshots ${sql(returned.map((p) => snapshotRow(p, now, "pools/multi", run.id)))} on conflict do nothing`;
    await ensureTokens(sql, returned);
    const updates = returned.map((p) => [
      p.address,
      p.name,
      p.dexId,
      p.baseTokenAddress,
      p.quoteTokenAddress,
      p.poolCreatedAt,
      p.reserveUsd,
      p.composition?.quoteLiquidityUsd ?? null,
      p.composition?.quoteBalance ?? null,
      p.launchpad?.completed ?? null,
      p.launchpad?.completedAt ?? null,
      p.launchpad?.migratedTo ?? null,
      tierFor({
        universe: byAddr.get(p.address)?.universe ?? "amm",
        poolCreatedAt: p.poolCreatedAt,
        lastQuoteLiquidityUsd: p.composition?.quoteLiquidityUsd ?? null,
        launchpadCompleted: p.launchpad?.completed ?? null,
        now,
      }),
    ]);
    await sql`
      update pools set
        name = coalesce(u.name, pools.name),
        dex_id = u.dex_id,
        base_token_address = coalesce(u.base_token_address, pools.base_token_address),
        quote_token_address = coalesce(u.quote_token_address, pools.quote_token_address),
        pool_created_at = coalesce(pools.pool_created_at, u.pool_created_at::timestamptz),
        initial_reserve_usd = coalesce(pools.initial_reserve_usd, u.reserve::double precision),
        initial_quote_liquidity_usd = coalesce(pools.initial_quote_liquidity_usd, u.quote_liq::double precision),
        initial_quote_balance = coalesce(pools.initial_quote_balance, u.quote_bal::double precision),
        initial_observed_at = coalesce(pools.initial_observed_at, ${now}),
        last_reserve_usd = u.reserve::double precision,
        last_quote_liquidity_usd = u.quote_liq::double precision,
        launchpad_completed = coalesce(u.lp_completed::boolean, pools.launchpad_completed),
        launchpad_completed_at = coalesce(u.lp_completed_at::timestamptz, pools.launchpad_completed_at),
        migrated_to_pool = coalesce(u.migrated_to, pools.migrated_to_pool),
        tier = u.tier,
        last_seen_at = ${now},
        missing_streak = 0,
        updated_at = now()
      from (values ${sql(updates)}) as u(address, name, dex_id, base_token_address, quote_token_address,
                 pool_created_at, reserve, quote_liq, quote_bal, lp_completed, lp_completed_at, migrated_to, tier)
      where pools.address = u.address`;
  }

  // Ausentes do multi: incrementa sequência; após N, confirma no endpoint individual.
  const missing = [...byAddr.keys()].filter((a) => !seen.has(a));
  if (missing.length) {
    await sql`update pools set missing_streak = missing_streak + 1, updated_at = now() where address in ${sql(missing)}`;
    const toCheck = missing.filter((a) => (byAddr.get(a)?.missing_streak ?? 0) + 1 >= MISSING_STREAK_CHECK);
    for (const address of toCheck) {
      try {
        const res = await api.pool(address, { composition: true });
        const p = normalizePool(res.data);
        if (p) {
          await sql`insert into pool_snapshots ${sql(snapshotRow(p, now, "pools/{address}", run.id))} on conflict do nothing`;
          await sql`
            update pools set missing_streak = 0, last_seen_at = ${now}, last_reserve_usd = ${p.reserveUsd},
              last_quote_liquidity_usd = ${p.composition?.quoteLiquidityUsd ?? null}
            where address = ${address}`;
        }
      } catch (e) {
        if (e instanceof CoinGeckoError && e.isNotFound) {
          await sql`update pools set unavailable_at = ${now} where address = ${address}`;
        } else {
          run.errors.push(`pool ${address}: ${String(e).slice(0, 200)}`);
        }
      }
    }
  }

  // Curvas graduadas: o pool de destino entra no universo 'migrated'
  const destinations = new Map(
    returned
      .filter((p) => byAddr.get(p.address)?.universe === "curve_sample" && p.launchpad?.migratedTo)
      .map((p) => [p.launchpad!.migratedTo!, p.address]),
  );
  if (destinations.size) {
    const existing = new Set(
      (await sql<{ address: string }[]>`select address from pools where address in ${sql([...destinations.keys()])}`).map((r) => r.address),
    );
    const newDest = [...destinations.keys()].filter((a) => !existing.has(a));
    if (newDest.length) {
      const pools = await fetchMulti(api, newDest, run);
      run.poolsNew += await insertNewPools(sql, pools, "migrated", now, run.id, destinations);
    }
  }

  const draining = returned
    .filter((p) => isDrainTrigger(byAddr.get(p.address)?.last_quote_liquidity_usd ?? null, p.composition?.quoteLiquidityUsd ?? null))
    .map((p) => p.address);
  // Pendências: pools drenados (fora da amostra de curvas) cujos eventos ainda não foram consultados,
  // por exemplo quando uma rodada teve mais drenagens que EVENTS_MAX_PER_RUN.
  const backlog = await sql<{ address: string }[]>`
    select p.address from pools p join pool_metrics m on m.pool_address = p.address
    where m.state_now = 'DRAINED' and p.events_checked_at is null and p.universe <> 'curve_sample'
      and p.excluded_reason is null
    order by p.first_seen_at desc limit ${EVENTS_MAX_PER_RUN}`;
  const toCheck = [...new Set([...draining, ...backlog.map((b) => b.address)])];
  if (toCheck.length) await fetchDrainEvents(sql, api, run, toCheck, opts.log);

  run.poolsSeen += returned.length;
  opts.log(`snapshots: ${due.length} devidos, ${returned.length} retornados, ${missing.length} ausentes`);
}

/** Token info (desenvolvedor, sinais de segurança) por rodada; novos pools primeiro, depois pendências. */
export const TOKEN_INFO_PER_RUN = Number(process.env.TOKEN_INFO_PER_RUN) || 120;

/**
 * Busca /tokens/{address}/info dos tokens base de pools AMM e migrados que ainda não têm.
 * O developer_address permite avisar sobre um pool novo antes de qualquer retirada.
 */
async function enrichTokens(sql: postgres.Sql, api: OnchainApi, run: RunState, log: (m: string) => void) {
  const pending = await sql<{ address: string }[]>`
    select t.address from tokens t
    where t.info_updated_at is null
      and exists (select 1 from pools p where p.base_token_address = t.address
                  and p.universe in ('amm', 'migrated') and p.excluded_reason is null)
    order by (select max(p.first_seen_at) from pools p where p.base_token_address = t.address) desc
    limit ${TOKEN_INFO_PER_RUN}`;
  let ok = 0;
  for (const group of chunk(pending.map((p) => p.address), 8)) {
    const results = await Promise.allSettled(group.map((a) => api.tokenInfo(a)));
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (r.status === "rejected") {
        if (r.reason instanceof CoinGeckoError && r.reason.isNotFound) {
          await sql`update tokens set info_updated_at = now() where address = ${group[i]}`;
        } else run.errors.push(`token info ${group[i]}: ${String(r.reason).slice(0, 160)}`);
        continue;
      }
      const t = normalizeTokenInfo(r.value.data);
      if (!t) continue;
      await sql`
        update tokens set
          developer_address = ${t.developerAddress},
          developer_holding_percentage = ${t.developerHoldingPercentage},
          gt_score = ${t.gtScore},
          holders_count = ${t.holdersCount},
          mint_authority = ${t.mintAuthority},
          freeze_authority = ${t.freezeAuthority},
          is_honeypot = ${t.isHoneypot},
          info_updated_at = now(),
          updated_at = now()
        where address = ${group[i]}`;
      ok++;
    }
  }
  log(`token info: ${ok} de ${pending.length} pendentes`);
}

/**
 * Mantém resolução total só nos últimos FULL_RESOLUTION_DAYS. Antes disso fica o
 * primeiro snapshot de cada pool em cada dia UTC (o snapshot inicial sempre sobrevive,
 * pois é o primeiro do seu dia). Roda no máximo a cada 6 h.
 */
async function prune(sql: postgres.Sql, log: (m: string) => void): Promise<number | null> {
  const [last] = await sql<{ at: Date | null }[]>`
    select max(finished_at) as at from collection_runs where snapshots_pruned is not null`;
  if (last?.at && Date.now() - new Date(last.at).getTime() < 6 * 3_600_000) return null;
  const res = await sql`
    delete from pool_snapshots s
    using (
      select pool_address, observed_at,
             row_number() over (partition by pool_address, date_trunc('day', observed_at at time zone 'UTC')
                                order by observed_at) as rn
      from pool_snapshots
      where observed_at < now() - make_interval(days => ${FULL_RESOLUTION_DAYS})
    ) x
    where s.pool_address = x.pool_address and s.observed_at = x.observed_at and x.rn > 1`;
  log(`poda: ${res.count} snapshots antigos removidos`);
  return res.count;
}

export async function collectOnce(
  sql: postgres.Sql,
  makeApi: (onCall: (r: CallRecord) => void) => OnchainApi,
  options: CollectOptions = {},
) {
  const opts: Required<CollectOptions> = {
    discoverMaxPages: options.discoverMaxPages ?? 10,
    discoverLookbackHours: options.discoverLookbackHours ?? 3,
    snapshotMaxPools: options.snapshotMaxPools ?? 6000,
    log: options.log ?? console.log,
  };

  // Evita rodadas sobrepostas (ex. dois agendamentos colidindo)
  const [running] = await sql<{ id: number }[]>`
    select id from collection_runs where status = 'running' and started_at > now() - interval '15 minutes' limit 1`;
  if (running) {
    opts.log(`rodada ${running.id} ainda em andamento; saindo.`);
    return null;
  }

  const [{ id }] = await sql<{ id: number }[]>`insert into collection_runs (kind) values ('collect') returning id`;
  const run: RunState = { id: Number(id), calls: [], errors: [], poolsSeen: 0, poolsNew: 0, tokens: new Map() };
  const api = makeApi((r) => run.calls.push(r));
  const now = new Date();

  const steps = [
    ["descoberta", discover],
    ["snapshots", snapshots],
    ["token info", (s: postgres.Sql, a: OnchainApi, r: RunState, o: Required<CollectOptions>) => enrichTokens(s, a, r, o.log)],
  ] as const;
  let failedSteps = 0;
  for (const [name, step] of steps) {
    try {
      await step(sql, api, run, opts, now);
    } catch (e) {
      failedSteps++;
      run.errors.push(`${name}: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`);
      opts.log(`erro em ${name}: ${e instanceof Error ? e.message : e}`);
    }
  }
  const status: "ok" | "partial" | "failed" =
    failedSteps === steps.length ? "failed" : run.errors.length ? "partial" : "ok";

  const apiRows = run.calls
    .filter((c) => !c.cached)
    .map((c) => ({
      at: c.at,
      endpoint: endpointTemplate(c.endpoint),
      status: c.status,
      duration_ms: Math.round(c.durationMs),
      attempt: c.attempt,
      run_id: run.id,
    }));
  for (const b of chunk(apiRows, 500)) await sql`insert into api_calls ${sql(b)}`;

  try {
    if (run.tokens.size) await upsertTokenDetails(sql, [...run.tokens.values()]);
  } catch (e) {
    run.errors.push(`tokens: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
  }

  let pruned: number | null = null;
  try {
    pruned = await prune(sql, opts.log);
  } catch (e) {
    run.errors.push(`poda: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
  }
  try {
    const [{ refresh_pool_metrics: n }] = await sql<{ refresh_pool_metrics: number }[]>`select refresh_pool_metrics()`;
    await sql`select refresh_drain_metrics()`;
    await sql`select refresh_developer_metrics()`;
    opts.log(`métricas: ${n} pools atualizados`);
  } catch (e) {
    run.errors.push(`métricas: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
  }
  const [{ bytes }] = await sql<{ bytes: string }[]>`select pg_database_size(current_database()) as bytes`;

  await sql`
    update collection_runs set
      finished_at = now(), status = ${status}, api_calls = ${apiRows.length},
      pools_seen = ${run.poolsSeen}, pools_new = ${run.poolsNew},
      errors = ${run.errors.length}, error_sample = ${run.errors.slice(0, 5).join(" | ") || null},
      db_bytes = ${Number(bytes)}, snapshots_pruned = ${pruned},
      entry_verdicts = ${run.entryVerdicts ? sql.json(run.entryVerdicts) : null}
    where id = ${run.id}`;
  opts.log(
    `rodada ${run.id}: ${status}, ${apiRows.length} chamadas, ${run.poolsNew} pools novos, ` +
      `${run.errors.length} erros, banco ${(Number(bytes) / 1e6).toFixed(1)} MB`,
  );
  return { runId: run.id, status, calls: apiRows.length, poolsNew: run.poolsNew, errors: run.errors };
}
