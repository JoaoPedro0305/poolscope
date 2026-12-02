/**
 * Consultas usadas pelas páginas. Leem pool_metrics (uma linha por pool, calculada no
 * Postgres) e agregados prontos, para não trafegar snapshots em massa.
 */
import "server-only";
import { z } from "zod";
import { calculateSurvivalRate, type PoolState, type SurvivalSummary } from "./analytics";
import { getDb } from "./db";

export const MAX_ENTRY_LAG_HOURS = 6;

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export interface RunInfo {
  finishedAt: Date | null;
  status: string | null;
  runsLast24h: number;
  callsLast24h: number;
}

export async function getRunInfo(): Promise<RunInfo> {
  const sql = getDb();
  const [r] = await sql`
    select
      (select finished_at from collection_runs where finished_at is not null order by id desc limit 1) as finished_at,
      (select status from collection_runs where finished_at is not null order by id desc limit 1) as status,
      (select count(*) from collection_runs where started_at > now() - interval '24 hours')::int as runs,
      (select coalesce(sum(api_calls), 0) from collection_runs where started_at > now() - interval '24 hours')::int as calls`;
  return { finishedAt: r.finished_at, status: r.status, runsLast24h: r.runs, callsLast24h: r.calls };
}

export interface Overview {
  pools: number;
  ammPools: number;
  curvePools: number;
  migratedPools: number;
  excluded: number;
  verifiableLiquidityUsd: number | null;
  volumeH24Usd: number | null;
  growing: number;
  declining: number;
  stable: number;
  noChange24h: number;
  highDecay: number;
  states: Record<string, number>;
  ageBuckets: { bucket: string; pools: number }[];
  liquidityBuckets: { bucket: string; pools: number }[];
  scatter: { address: string; name: string | null; liquidity: number; volume: number }[];
  intake: { hour: string; accepted: number; belowFloor: number; imbalanced: number; quoteNotAllowed: number }[];
}

export async function getOverview(): Promise<Overview> {
  const sql = getDb();
  const [t] = await sql`
    select
      count(*)::int as pools,
      count(*) filter (where p.universe = 'amm')::int as amm,
      count(*) filter (where p.universe = 'curve_sample')::int as curves,
      count(*) filter (where p.universe = 'migrated')::int as migrated,
      sum(m.quote_liquidity_usd) filter (where p.universe <> 'curve_sample') as liq,
      sum(m.volume_h24_usd) filter (where p.universe <> 'curve_sample') as vol,
      count(*) filter (where m.change_24h_pct > 10)::int as growing,
      count(*) filter (where m.change_24h_pct < -10)::int as declining,
      count(*) filter (where abs(m.change_24h_pct) <= 10)::int as stable,
      count(*) filter (where m.change_24h_pct is null)::int as no_change,
      count(*) filter (where m.decay_7d_pct_per_day <= -20 and m.decay_7d_r2 >= 0.5)::int as high_decay,
      (select count(*) from pools where excluded_reason is not null)::int as excluded
    from pools p join pool_metrics m on m.pool_address = p.address
    where p.excluded_reason is null`;

  const states = await sql`
    select m.state_now as state, count(*)::int as n
    from pool_metrics m join pools p on p.address = m.pool_address
    where p.universe <> 'curve_sample'
    group by 1`;

  const ages = await sql`
    select bucket, count(*)::int as pools from (
      select case
        when age_hours < 6 then '0–6h' when age_hours < 24 then '6–24h' when age_hours < 72 then '1–3d'
        when age_hours < 168 then '3–7d' when age_hours < 720 then '7–30d' else '30d+' end as bucket,
        case
        when age_hours < 6 then 1 when age_hours < 24 then 2 when age_hours < 72 then 3
        when age_hours < 168 then 4 when age_hours < 720 then 5 else 6 end as ord
      from pool_metrics m join pools p on p.address = m.pool_address
      where p.universe <> 'curve_sample' and age_hours is not null
    ) x group by bucket, ord order by ord`;

  const liq = await sql`
    select bucket, count(*)::int as pools from (
      select case
        when quote_liquidity_usd < 250 then '<$250' when quote_liquidity_usd < 12500 then '$250–12.5k'
        when quote_liquidity_usd < 25000 then '$12.5–25k' when quote_liquidity_usd < 50000 then '$25–50k'
        when quote_liquidity_usd < 100000 then '$50–100k' when quote_liquidity_usd < 250000 then '$100–250k'
        else '$250k+' end as bucket,
        case
        when quote_liquidity_usd < 250 then 1 when quote_liquidity_usd < 12500 then 2 when quote_liquidity_usd < 25000 then 3
        when quote_liquidity_usd < 50000 then 4 when quote_liquidity_usd < 100000 then 5 when quote_liquidity_usd < 250000 then 6
        else 7 end as ord
      from pool_metrics m join pools p on p.address = m.pool_address
      where p.universe <> 'curve_sample' and quote_liquidity_usd is not null
    ) x group by bucket, ord order by ord`;

  const scatter = await sql`
    select m.pool_address as address, p.name, m.quote_liquidity_usd as liquidity, m.volume_h24_usd as volume
    from pool_metrics m join pools p on p.address = m.pool_address
    where p.universe <> 'curve_sample' and m.quote_liquidity_usd >= 250 and m.volume_h24_usd > 0
    order by m.quote_liquidity_usd desc limit 1500`;

  const intake = await sql`
    select to_char(date_trunc('hour', started_at), 'YYYY-MM-DD"T"HH24:00"Z"') as hour,
      sum(coalesce((entry_verdicts->>'ok')::int, 0))::int as accepted,
      sum(coalesce((entry_verdicts->>'below_floor')::int, 0))::int as below_floor,
      sum(coalesce((entry_verdicts->>'imbalanced')::int, 0))::int as imbalanced,
      sum(coalesce((entry_verdicts->>'quote_not_allowed')::int, 0))::int as quote_not_allowed
    from collection_runs
    where entry_verdicts is not null and started_at > now() - interval '72 hours'
    group by 1 order by 1`;

  return {
    pools: t.pools,
    ammPools: t.amm,
    curvePools: t.curves,
    migratedPools: t.migrated,
    excluded: t.excluded,
    verifiableLiquidityUsd: n(t.liq),
    volumeH24Usd: n(t.vol),
    growing: t.growing,
    declining: t.declining,
    stable: t.stable,
    noChange24h: t.no_change,
    highDecay: t.high_decay,
    states: Object.fromEntries(states.map((s) => [s.state ?? "UNKNOWN", s.n])),
    ageBuckets: ages.map((a) => ({ bucket: a.bucket, pools: a.pools })),
    liquidityBuckets: liq.map((a) => ({ bucket: a.bucket, pools: a.pools })),
    scatter: scatter.map((s) => ({ address: s.address, name: s.name, liquidity: Number(s.liquidity), volume: Number(s.volume) })),
    intake: intake.map((i) => ({
      hour: i.hour,
      accepted: i.accepted,
      belowFloor: i.below_floor,
      imbalanced: i.imbalanced,
      quoteNotAllowed: i.quote_not_allowed,
    })),
  };
}

// ---------------------------------------------------------------- Liquidity pulls

export interface DrainStats {
  tracked: number;
  drained: number;
  byCause: { lp_removal: number; sell_off: number; undetermined: number };
  byDex: { dex: string; pools: number; pulled: number; medianMinutesToPull: number | null }[];
  /** Uma observação por pool para o Kaplan–Meier (minutos desde a criação). */
  observations: { entry: number; exit: number; event: boolean; devGroup: DevGroup }[];
}

/**
 * Histórico do desenvolvedor no momento do lançamento do pool:
 * known_puller = já tinha retirado liquidez de outro pool acompanhado antes;
 * no_history = desenvolvedor conhecido, sem retirada anterior; unknown = API não informa.
 */
export type DevGroup = "known_puller" | "no_history" | "unknown";

export async function getDrainStats(): Promise<DrainStats> {
  const sql = getDb();
  const rows = await sql`
    select p.dex_id,
           m.state_now,
           m.drain_cause,
           extract(epoch from (p.first_seen_at - p.pool_created_at)) / 60 as entry_min,
           extract(epoch from (m.latest_observed_at - p.pool_created_at)) / 60 as last_min,
           m.minutes_to_first_remove as first_pull_min,
           m.developer_address, m.dev_prior_pulls,
           (select extract(epoch from (min(le.block_timestamp) - p.pool_created_at)) / 60
              from liquidity_events le
             where le.pool_address = p.address and le.kind = 'remove' and le.block_timestamp >= p.first_seen_at) as pull_min
    from pools p join pool_metrics m on m.pool_address = p.address
    where p.universe = 'amm' and p.excluded_reason is null and p.pool_created_at is not null and m.latest_observed_at is not null`;

  const byCause = { lp_removal: 0, sell_off: 0, undetermined: 0 };
  const dexAgg = new Map<string, { pools: number; pulled: number; minutes: number[] }>();
  const observations: DrainStats["observations"] = [];
  let drained = 0;
  for (const r of rows) {
    const cause = r.drain_cause as keyof typeof byCause | null;
    if (r.state_now === "DRAINED") {
      drained++;
      if (cause && cause in byCause) byCause[cause]++;
    }
    const entry = Math.max(0, Number(r.entry_min));
    const pull = r.pull_min === null ? null : Number(r.pull_min);
    const pulled = cause === "lp_removal" && pull !== null && pull > entry;
    const exit = pulled ? pull! : Number(r.last_min);
    const devGroup: DevGroup = !r.developer_address ? "unknown" : Number(r.dev_prior_pulls) > 0 ? "known_puller" : "no_history";
    if (exit > entry) observations.push({ entry, exit, event: pulled, devGroup });

    const d = dexAgg.get(r.dex_id) ?? { pools: 0, pulled: 0, minutes: [] };
    d.pools++;
    if (cause === "lp_removal") {
      d.pulled++;
      // Mediana: primeira retirada real desde a criação. (O Kaplan–Meier acima usa só
      // retiradas após a primeira observação, por causa da entrada atrasada.)
      if (r.first_pull_min !== null) d.minutes.push(Number(r.first_pull_min));
    }
    dexAgg.set(r.dex_id, d);
  }
  const median = (xs: number[]) => {
    if (!xs.length) return null;
    const s = [...xs].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  return {
    tracked: rows.length,
    drained,
    byCause,
    byDex: [...dexAgg.entries()]
      .map(([dex, d]) => ({ dex, pools: d.pools, pulled: d.pulled, medianMinutesToPull: median(d.minutes) }))
      .sort((a, b) => b.pools - a.pools),
    observations,
  };
}

// ---------------------------------------------------------------- Serial pullers

export interface WalletRow {
  wallet: string;
  pools: number;
  pulled: number;
  medianMinutesToPull: number | null;
  withdrawnUsd: number | null;
  firstLaunch: Date | null;
  lastLaunch: Date | null;
  sampleNames: string[];
}

export interface PullerOverview {
  pulledPools: number;
  pullerWallets: number;
  pullerIsDeveloper: number;
  pullerNotDeveloper: number;
  /** Menor número de carteiras que somam metade das retiradas. */
  walletsForHalf: number;
  wallets: WalletRow[];
}

export async function getPullerOverview(limit = 60): Promise<PullerOverview> {
  const sql = getDb();
  const [s] = await sql`
    select count(*) filter (where m.drain_cause = 'lp_removal' and m.puller_address is not null)::int as pulled,
           count(distinct m.puller_address) filter (where m.drain_cause = 'lp_removal')::int as wallets,
           count(*) filter (where m.puller_is_developer)::int as is_dev,
           count(*) filter (where m.puller_is_developer = false)::int as not_dev
    from pool_metrics m join pools p on p.address = m.pool_address
    where p.universe = 'amm' and p.excluded_reason is null`;
  const counts = await sql`
    select count(*)::int as n from pool_metrics m join pools p on p.address = m.pool_address
    where p.universe = 'amm' and p.excluded_reason is null and m.drain_cause = 'lp_removal' and m.puller_address is not null
    group by m.puller_address order by 1 desc`;
  let acc = 0;
  let walletsForHalf = 0;
  for (const c of counts) {
    acc += c.n;
    walletsForHalf++;
    if (acc * 2 >= s.pulled) break;
  }
  const rows = await sql`
    select m.developer_address as wallet,
           count(*)::int as pools,
           count(*) filter (where m.drain_cause = 'lp_removal')::int as pulled,
           percentile_cont(0.5) within group (order by m.minutes_to_first_remove)
             filter (where m.drain_cause = 'lp_removal') as med_min,
           min(p.pool_created_at) as first_launch,
           max(p.pool_created_at) as last_launch,
           (array_agg(distinct p.name))[1:3] as names,
           (select sum(le.value_usd) from liquidity_events le
             where le.kind = 'remove' and le.from_address = m.developer_address) as withdrawn
    from pool_metrics m join pools p on p.address = m.pool_address
    where p.universe = 'amm' and p.excluded_reason is null and m.developer_address is not null
    group by m.developer_address
    having count(*) filter (where m.drain_cause = 'lp_removal') >= 2
    order by pulled desc, pools desc
    limit ${limit}`;
  return {
    pulledPools: s.pulled,
    pullerWallets: s.wallets,
    pullerIsDeveloper: s.is_dev,
    pullerNotDeveloper: s.not_dev,
    walletsForHalf,
    wallets: rows.map((r) => ({
      wallet: r.wallet,
      pools: r.pools,
      pulled: r.pulled,
      medianMinutesToPull: n(r.med_min),
      withdrawnUsd: n(r.withdrawn),
      firstLaunch: r.first_launch,
      lastLaunch: r.last_launch,
      sampleNames: (r.names ?? []).filter(Boolean),
    })),
  };
}

// ---------------------------------------------------------------- Live warnings

export interface LiveWarningRow {
  address: string;
  name: string | null;
  dexId: string;
  ageMinutes: number;
  quoteLiquidityUsd: number | null;
  volumeH24Usd: number | null;
  devPriorPulls: number;
  developer: string | null;
  state: string | null;
}

export interface RecentPullRow {
  address: string;
  name: string | null;
  dexId: string;
  pulledAt: Date;
  minutesToPull: number | null;
  devPriorPulls: number;
  removedQuote: number | null;
  quoteSymbol: string | null;
}

export async function getLiveWarnings() {
  const sql = getDb();
  const [s] = await sql`
    select count(*)::int as launched,
           count(*) filter (where m.drain_cause = 'lp_removal')::int as pulled,
           count(*) filter (where m.state_now in ('ACTIVE', 'DORMANT'))::int as live
    from pool_metrics m join pools p on p.address = m.pool_address
    where p.universe = 'amm' and p.excluded_reason is null and m.dev_prior_pulls > 0
      and p.pool_created_at > now() - interval '24 hours'`;
  const [base] = await sql`
    select count(*)::int as launched, count(*) filter (where m.drain_cause = 'lp_removal')::int as pulled
    from pool_metrics m join pools p on p.address = m.pool_address
    where p.universe = 'amm' and p.excluded_reason is null and m.developer_address is not null and m.dev_prior_pulls = 0
      and p.pool_created_at > now() - interval '24 hours'`;
  const live = await sql`
    select p.address, p.name, p.dex_id, extract(epoch from (now() - p.pool_created_at)) / 60 as age_min,
           m.quote_liquidity_usd, m.volume_h24_usd, m.dev_prior_pulls, m.developer_address, m.state_now
    from pool_metrics m join pools p on p.address = m.pool_address
    where p.universe = 'amm' and p.excluded_reason is null and m.dev_prior_pulls > 0
      and m.state_now in ('ACTIVE', 'DORMANT') and p.pool_created_at > now() - interval '48 hours'
    order by p.pool_created_at desc limit 60`;
  const pulls = await sql`
    select p.address, p.name, p.dex_id, m.first_remove_at, m.minutes_to_first_remove, m.dev_prior_pulls,
           m.removed_quote, qt.symbol as quote_symbol
    from pool_metrics m join pools p on p.address = m.pool_address
    left join tokens qt on qt.address = p.quote_token_address
    where p.universe = 'amm' and p.excluded_reason is null and m.drain_cause = 'lp_removal'
      and m.dev_prior_pulls > 0 and m.first_remove_at is not null
    order by m.first_remove_at desc limit 20`;
  return {
    last24h: { launched: s.launched as number, pulled: s.pulled as number, live: s.live as number },
    baseline24h: { launched: base.launched as number, pulled: base.pulled as number },
    live: live.map(
      (r): LiveWarningRow => ({
        address: r.address,
        name: r.name,
        dexId: r.dex_id,
        ageMinutes: Number(r.age_min),
        quoteLiquidityUsd: n(r.quote_liquidity_usd),
        volumeH24Usd: n(r.volume_h24_usd),
        devPriorPulls: Number(r.dev_prior_pulls),
        developer: r.developer_address,
        state: r.state_now,
      }),
    ),
    recentPulls: pulls.map(
      (r): RecentPullRow => ({
        address: r.address,
        name: r.name,
        dexId: r.dex_id,
        pulledAt: r.first_remove_at,
        minutesToPull: n(r.minutes_to_first_remove),
        devPriorPulls: Number(r.dev_prior_pulls),
        removedQuote: n(r.removed_quote),
        quoteSymbol: r.quote_symbol,
      }),
    ),
  };
}

/** Histórico de um desenvolvedor visto a partir de um pool (para o alerta na página do pool). */
export async function getDeveloperHistory(developer: string, excludePool: string) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(developer)) return null;
  const sql = getDb();
  const [r] = await sql`
    select count(*)::int as pools,
           count(*) filter (where m.drain_cause = 'lp_removal')::int as pulled
    from pool_metrics m join pools p on p.address = m.pool_address
    where m.developer_address = ${developer} and p.universe = 'amm' and p.excluded_reason is null
      and p.address <> ${excludePool}`;
  return { otherPools: r.pools as number, otherPulled: r.pulled as number };
}

// ---------------------------------------------------------------- Survival

export type Horizon = "24h" | "7d" | "30d";
export const HORIZONS: Horizon[] = ["24h", "7d", "30d"];

export interface CohortRow {
  day: string; // YYYY-MM-DD (UTC) de criação
  size: number;
  horizons: Record<Horizon, { summary: SurvivalSummary | null; reason: string | null; counts: Record<string, number>; medianRetention: number | null }>;
}

export async function getCohorts(opts: { dex?: string | null } = {}): Promise<CohortRow[]> {
  const sql = getDb();
  const dexFilter = opts.dex ? sql`and p.dex_id = ${opts.dex}` : sql``;
  const rows = await sql`
    select to_char(date_trunc('day', p.pool_created_at at time zone 'UTC'), 'YYYY-MM-DD') as day, h.horizon, h.state,
           count(*)::int as n
    from pools p
    join pool_metrics m on m.pool_address = p.address
    cross join lateral (values ('24h', m.state_24h), ('7d', m.state_7d), ('30d', m.state_30d)) as h(horizon, state)
    where p.universe = 'amm' and p.excluded_reason is null and p.pool_created_at is not null
      and m.entry_lag_hours <= ${MAX_ENTRY_LAG_HOURS} ${dexFilter}
    group by 1, 2, 3`;

  // medianas por dia × horizonte (sobre todos os estados com retenção conhecida)
  const med = await sql`
    select to_char(date_trunc('day', p.pool_created_at at time zone 'UTC'), 'YYYY-MM-DD') as day, h.horizon,
           percentile_cont(0.5) within group (order by h.retention) as med_ret
    from pools p
    join pool_metrics m on m.pool_address = p.address
    cross join lateral (values ('24h', m.retention_24h_pct), ('7d', m.retention_7d_pct), ('30d', m.retention_30d_pct)) as h(horizon, retention)
    where p.universe = 'amm' and p.excluded_reason is null and p.pool_created_at is not null
      and m.entry_lag_hours <= ${MAX_ENTRY_LAG_HOURS} and h.retention is not null ${dexFilter}
    group by 1, 2`;
  const medMap = new Map(med.map((r) => [`${r.day}|${r.horizon}`, n(r.med_ret)]));

  const byDay = new Map<string, Map<Horizon, Record<string, number>>>();
  for (const r of rows) {
    if (!byDay.has(r.day)) byDay.set(r.day, new Map());
    const hm = byDay.get(r.day)!;
    if (!hm.has(r.horizon)) hm.set(r.horizon, {});
    hm.get(r.horizon)![r.state ?? "UNKNOWN"] = r.n;
  }

  return [...byDay.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([day, hm]) => {
      const horizons = {} as CohortRow["horizons"];
      let size = 0;
      for (const h of HORIZONS) {
        const counts = hm.get(h) ?? {};
        const states = Object.entries(counts).flatMap(([state, c]) => Array.from({ length: c }, () => ({ state: state as PoolState | "NOT_REACHED" })));
        size = Math.max(size, states.length);
        const r = calculateSurvivalRate(states);
        horizons[h] = {
          summary: r.ok ? r.value : null,
          reason: r.ok ? null : r.reason,
          counts,
          medianRetention: medMap.get(`${day}|${h}`) ?? null,
        };
      }
      return { day, size, horizons };
    });
}

export async function getDexesWithPools(): Promise<{ dex: string; pools: number }[]> {
  const sql = getDb();
  const rows = await sql`
    select dex_id as dex, count(*)::int as pools from pools
    where excluded_reason is null and universe = 'amm' group by 1 order by 2 desc`;
  return rows.map((r) => ({ dex: r.dex, pools: r.pools }));
}

// ---------------------------------------------------------------- Explore

export const SORTS = ["liquidity", "volume", "change24h", "decay", "retention", "age", "vlr"] as const;

export const ExploreParams = z.object({
  q: z.string().trim().max(64).optional().catch(undefined),
  dex: z.string().regex(/^[a-z0-9-]{2,40}$/).optional().catch(undefined),
  minLiq: z.coerce.number().min(0).max(1e10).optional().catch(undefined),
  minVol: z.coerce.number().min(0).max(1e12).optional().catch(undefined),
  maxAgeH: z.coerce.number().min(0).max(24 * 365).optional().catch(undefined),
  minAgeH: z.coerce.number().min(0).max(24 * 365).optional().catch(undefined),
  state: z.enum(["ACTIVE", "DORMANT", "DRAINED", "MIGRATED", "UNAVAILABLE", "UNKNOWN"]).optional().catch(undefined),
  universe: z.enum(["amm", "curve_sample", "migrated"]).optional().catch(undefined),
  dev: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/).optional().catch(undefined),
  sort: z.enum(SORTS).catch("liquidity"),
  dir: z.enum(["asc", "desc"]).catch("desc"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type ExploreParams = z.infer<typeof ExploreParams>;

export interface PoolListRow {
  address: string;
  name: string | null;
  dexId: string;
  universe: string;
  baseSymbol: string | null;
  quoteSymbol: string | null;
  baseToken: string | null;
  quoteToken: string | null;
  ageHours: number | null;
  quoteLiquidityUsd: number | null;
  reserveUsd: number | null;
  volumeH24Usd: number | null;
  change24hPct: number | null;
  retentionPct: number | null;
  decay7d: number | null;
  decayR2: number | null;
  decayPoints: number | null;
  vlr: number | null;
  txsH24: number | null;
  priceChangeH24: number | null;
  stateNow: string | null;
}

export const PAGE_SIZE = 25;

export async function explorePools(p: ExploreParams): Promise<{ rows: PoolListRow[]; total: number }> {
  const sql = getDb();
  const sortCol = {
    liquidity: sql`m.quote_liquidity_usd`,
    volume: sql`m.volume_h24_usd`,
    change24h: sql`m.change_24h_pct`,
    decay: sql`m.decay_7d_pct_per_day`,
    retention: sql`m.retention_pct`,
    age: sql`m.age_hours`,
    vlr: sql`m.vlr`,
  }[p.sort];
  const dir = p.dir === "asc" ? sql`asc` : sql`desc`;
  const like = p.q ? `%${p.q.replace(/[%_\\]/g, (c) => "\\" + c)}%` : null;
  const where = sql`
    p.excluded_reason is null
    ${p.universe ? sql`and p.universe = ${p.universe}` : sql``}
    ${p.dev ? sql`and m.developer_address = ${p.dev}` : sql``}
    ${p.dex ? sql`and p.dex_id = ${p.dex}` : sql``}
    ${p.minLiq !== undefined ? sql`and m.quote_liquidity_usd >= ${p.minLiq}` : sql``}
    ${p.minVol !== undefined ? sql`and m.volume_h24_usd >= ${p.minVol}` : sql``}
    ${p.maxAgeH !== undefined ? sql`and m.age_hours <= ${p.maxAgeH}` : sql``}
    ${p.minAgeH !== undefined ? sql`and m.age_hours >= ${p.minAgeH}` : sql``}
    ${p.sort === "decay" ? sql`and m.decay_7d_pct_per_day is not null` : sql``}
    ${p.sort === "retention" ? sql`and m.retention_pct is not null` : sql``}
    ${p.state ? sql`and m.state_now = ${p.state}` : sql``}
    ${like ? sql`and (p.name ilike ${like} or p.address = ${p.q!} or p.base_token_address = ${p.q!})` : sql``}`;

  const [{ total }] = await sql`
    select count(*)::int as total from pools p join pool_metrics m on m.pool_address = p.address where ${where}`;
  const rows = await sql`
    select p.address, p.name, p.dex_id, p.universe, p.base_token_address, p.quote_token_address,
           bt.symbol as base_symbol, qt.symbol as quote_symbol,
           m.age_hours, m.quote_liquidity_usd, m.reserve_usd, m.volume_h24_usd, m.change_24h_pct, m.retention_pct,
           m.decay_7d_pct_per_day, m.decay_7d_r2, m.decay_7d_points, m.vlr,
           m.buys_h24, m.sells_h24, m.state_now,
           (select price_change_h24 from pool_snapshots s where s.pool_address = p.address order by observed_at desc limit 1) as pc24
    from pools p
    join pool_metrics m on m.pool_address = p.address
    left join tokens bt on bt.address = p.base_token_address
    left join tokens qt on qt.address = p.quote_token_address
    where ${where}
    order by ${sortCol} ${dir} nulls last, p.address
    limit ${PAGE_SIZE} offset ${(p.page - 1) * PAGE_SIZE}`;

  return {
    total,
    rows: rows.map((r) => ({
      address: r.address,
      name: r.name,
      dexId: r.dex_id,
      universe: r.universe,
      baseSymbol: r.base_symbol,
      quoteSymbol: r.quote_symbol,
      baseToken: r.base_token_address,
      quoteToken: r.quote_token_address,
      ageHours: n(r.age_hours),
      quoteLiquidityUsd: n(r.quote_liquidity_usd),
      reserveUsd: n(r.reserve_usd),
      volumeH24Usd: n(r.volume_h24_usd),
      change24hPct: n(r.change_24h_pct),
      retentionPct: n(r.retention_pct),
      decay7d: n(r.decay_7d_pct_per_day),
      decayR2: n(r.decay_7d_r2),
      decayPoints: n(r.decay_7d_points),
      vlr: n(r.vlr),
      txsH24: r.buys_h24 === null && r.sells_h24 === null ? null : (r.buys_h24 ?? 0) + (r.sells_h24 ?? 0),
      priceChangeH24: n(r.pc24),
      stateNow: r.state_now,
    })),
  };
}

// ---------------------------------------------------------------- Compare

export const MAX_COMPARE = 5;

export async function getCompare(addresses: string[]) {
  const valid = [...new Set(addresses)].filter((a) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)).slice(0, MAX_COMPARE);
  if (!valid.length) return { rows: [] as PoolListRow[], series: [] as { address: string; t: number; bal: number | null }[] };
  const sql = getDb();
  const { rows } = await explorePoolsByAddress(valid);
  const series = await sql`
    select pool_address as address, observed_at, quote_balance
    from pool_snapshots where pool_address in ${sql(valid)} order by observed_at`;
  return {
    rows,
    series: series.map((s) => ({ address: s.address as string, t: new Date(s.observed_at).getTime(), bal: n(s.quote_balance) })),
  };
}

async function explorePoolsByAddress(addresses: string[]) {
  const sql = getDb();
  const rows = await sql`
    select p.address, p.name, p.dex_id, p.universe, p.base_token_address, p.quote_token_address,
           bt.symbol as base_symbol, qt.symbol as quote_symbol,
           m.age_hours, m.quote_liquidity_usd, m.reserve_usd, m.volume_h24_usd, m.change_24h_pct, m.retention_pct,
           m.decay_7d_pct_per_day, m.decay_7d_r2, m.decay_7d_points, m.vlr, m.buys_h24, m.sells_h24, m.state_now
    from pools p
    left join pool_metrics m on m.pool_address = p.address
    left join tokens bt on bt.address = p.base_token_address
    left join tokens qt on qt.address = p.quote_token_address
    where p.address in ${sql(addresses)}`;
  const byAddr = new Map(rows.map((r) => [r.address, r]));
  return {
    rows: addresses
      .map((a) => byAddr.get(a))
      .filter((r): r is NonNullable<typeof r> => !!r)
      .map(
        (r): PoolListRow => ({
          address: r.address,
          name: r.name,
          dexId: r.dex_id,
          universe: r.universe,
          baseSymbol: r.base_symbol,
          quoteSymbol: r.quote_symbol,
          baseToken: r.base_token_address,
          quoteToken: r.quote_token_address,
          ageHours: n(r.age_hours),
          quoteLiquidityUsd: n(r.quote_liquidity_usd),
          reserveUsd: n(r.reserve_usd),
          volumeH24Usd: n(r.volume_h24_usd),
          change24hPct: n(r.change_24h_pct),
          retentionPct: n(r.retention_pct),
          decay7d: n(r.decay_7d_pct_per_day),
          decayR2: n(r.decay_7d_r2),
          decayPoints: n(r.decay_7d_points),
          vlr: n(r.vlr),
          txsH24: r.buys_h24 === null && r.sells_h24 === null ? null : (r.buys_h24 ?? 0) + (r.sells_h24 ?? 0),
          priceChangeH24: null,
          stateNow: r.state_now,
        }),
      ),
  };
}

// ---------------------------------------------------------------- Pool detail

const ADDRESS = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);

export async function getPoolDetail(address: string) {
  if (!ADDRESS.safeParse(address).success) return null;
  const sql = getDb();
  const [pool] = await sql`
    select p.*, bt.symbol as base_symbol, bt.name as base_name, bt.coingecko_coin_id as base_cg_id,
           qt.symbol as quote_symbol, qt.name as quote_name,
           m.state_now, m.state_24h, m.state_7d, m.state_30d, m.retention_24h_pct, m.retention_7d_pct, m.retention_30d_pct,
           m.entry_lag_hours, m.computed_at,
           m.developer_address, m.dev_prior_pulls, m.dev_prior_pools, m.puller_address, m.puller_is_developer,
           bt.gt_score as base_gt_score, bt.holders_count as base_holders, bt.mint_authority as base_mint_authority,
           bt.freeze_authority as base_freeze_authority, bt.developer_holding_percentage as base_dev_holding,
           m.drain_cause, m.first_remove_at, m.removed_quote, m.minutes_to_first_remove, m.remove_count
    from pools p
    left join tokens bt on bt.address = p.base_token_address
    left join tokens qt on qt.address = p.quote_token_address
    left join pool_metrics m on m.pool_address = p.address
    where p.address = ${address}`;
  if (!pool) return null;
  const snapshots = await sql`
    select observed_at, quote_liquidity_usd, quote_balance, base_liquidity_usd, reserve_usd, volume_h1_usd, volume_h24_usd,
           buys_h24, sells_h24, buyers_h24, sellers_h24, base_price_usd, quote_price_usd, price_change_h24, source
    from pool_snapshots where pool_address = ${address} order by observed_at asc limit 3000`;
  const events = await sql`
    select block_timestamp, kind, base_token_amount, quote_token_amount, value_usd, tx_hash, from_address
    from liquidity_events where pool_address = ${address} order by block_timestamp desc limit 50`;
  return { pool, snapshots, events };
}
