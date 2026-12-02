import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TimeArea } from "@/components/charts";
import { Delta, Empty, PageHeader, Panel, SourceLine, Stat, StateBadge, STATE_META } from "@/components/ui";
import {
  calculateLiquidityChangeOverWindow,
  calculateLiquidityDecay,
  calculatePoolAge,
  calculateLiquidityRetention,
  calculateVolumeLiquidityRatio,
  classifyPoolActivity,
  latestSnapshot,
  WINDOWS,
  type Reason,
  type Snapshot,
} from "@/lib/analytics";
import { dexName, fmtAge, fmtDateTime, fmtNum, fmtPct, fmtRatio, fmtUsd, shortAddr } from "@/lib/format";
import { getDeveloperHistory, getPoolDetail } from "@/lib/queries";

export const revalidate = 300;

type Params = { params: Promise<{ address: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { address } = await params;
  const d = await getPoolDetail(address);
  const title = d?.pool.name ?? "Pool";
  const image = `/api/og/pool/${address}`;
  return {
    title,
    openGraph: { title: `${title} · PoolScope`, images: [{ url: image, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", title: `${title} · PoolScope`, images: [image] },
  };
}

const REASON_TEXT: Record<Reason, string> = {
  missing: "data missing",
  invalid: "invalid value",
  zero_base: "base value is zero",
  insufficient_history: "not enough history yet",
  stale: "latest reading too old",
  not_reached: "horizon not reached",
};

const LABEL_TEXT: Record<string, string> = {
  STABLE_LIQUIDITY: "Stable liquidity",
  GROWING_LIQUIDITY: "Growing liquidity",
  DECLINING_LIQUIDITY: "Declining liquidity",
  HIGH_LIQUIDITY_DECAY: "High liquidity decay",
  HIGH_ACTIVITY: "High activity",
  LOW_ACTIVITY: "Low activity",
  INSUFFICIENT_DATA: "Insufficient data",
};

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export default async function PoolPage({ params }: Params) {
  const { address } = await params;
  const d = await getPoolDetail(address);
  if (!d) notFound();
  const { pool, events } = d;
  const now = new Date();
  const devHistory = pool.developer_address ? await getDeveloperHistory(pool.developer_address, pool.address) : null;
  const priorPulls = pool.dev_prior_pulls === null || pool.dev_prior_pulls === undefined ? null : Number(pool.dev_prior_pulls);

  const snaps: Snapshot[] = d.snapshots.map((s) => ({
    observedAt: new Date(s.observed_at),
    quoteLiquidityUsd: num(s.quote_liquidity_usd),
    quoteBalance: num(s.quote_balance),
    reserveUsd: num(s.reserve_usd),
    volumeH24Usd: num(s.volume_h24_usd),
    buysH24: num(s.buys_h24),
    sellsH24: num(s.sells_h24),
    buyersH24: num(s.buyers_h24),
  }));
  const latest = latestSnapshot(snaps);
  const latestRaw = d.snapshots.at(-1);
  const quoteSym: string = pool.quote_symbol ?? "quote";

  const windows = [
    { label: "1 hour", r: calculateLiquidityChangeOverWindow(snaps, WINDOWS.h1, now) },
    { label: "24 hours", r: calculateLiquidityChangeOverWindow(snaps, WINDOWS.h24, now) },
    { label: "7 days", r: calculateLiquidityChangeOverWindow(snaps, WINDOWS.d7, now) },
  ];
  const decay = calculateLiquidityDecay(snaps, WINDOWS.d7, now);
  const retention = calculateLiquidityRetention(latest?.quoteBalance ?? null, num(pool.initial_quote_balance));
  const vlr = calculateVolumeLiquidityRatio(latest?.volumeH24Usd ?? null, latest?.quoteLiquidityUsd ?? null);
  const age = calculatePoolAge(pool.pool_created_at ? new Date(pool.pool_created_at) : null, now);
  const labels = classifyPoolActivity(snaps, now);
  const quoteShare = latest?.quoteLiquidityUsd !== null && latest?.reserveUsd ? (latest!.quoteLiquidityUsd! / latest!.reserveUsd) * 100 : null;

  const series = d.snapshots.map((s) => ({
    t: new Date(s.observed_at).getTime(),
    bal: num(s.quote_balance),
    usd: num(s.quote_liquidity_usd),
    vol: num(s.volume_h24_usd),
    price: num(s.base_price_usd),
  }));

  return (
    <div className="fade-in">
      <PageHeader
        title={pool.name ?? shortAddr(pool.address)}
        lede={
          <>
            {dexName(pool.dex_id)} pool created {fmtDateTime(pool.pool_created_at)}.{" "}
            {pool.universe === "amm" && "Entered PoolScope's tracked set through the liquidity filter."}
            {pool.universe === "migrated" && "Destination of a sampled launchpad curve that graduated."}
            {pool.universe === "curve_sample" && "Part of the 1-in-10 launchpad curve sample."}
          </>
        }
        aside={
          <div className="flex flex-col gap-1 text-xs md:items-end">
            <span className="num text-muted" title={pool.address}>
              {pool.address}
            </span>
            <span className="flex gap-3">
              <a href={`https://www.geckoterminal.com/solana/pools/${pool.address}`} target="_blank" rel="noreferrer" className="text-ink-2 underline hover:text-ink">
                GeckoTerminal
              </a>
              <a href={`https://solscan.io/account/${pool.address}`} target="_blank" rel="noreferrer" className="text-ink-2 underline hover:text-ink">
                Solscan
              </a>
              <Link href={`/compare?a=${pool.address}`} className="text-ink-2 underline hover:text-ink">
                Compare
              </Link>
            </span>
          </div>
        }
      />

      {pool.excluded_reason && (
        <p className="mb-6 rounded-md border border-line-strong bg-surface-2 px-4 py-3 text-sm text-ink-2">
          Excluded from all statistics: {pool.excluded_reason === "imbalanced_at_entry" ? "its quote side was under 20% of the reported reserve when it entered (self-priced liquidity)." : pool.excluded_reason}
        </p>
      )}

      {priorPulls !== null && priorPulls > 0 && (
        <p className="mb-6 rounded-md border px-4 py-3 text-sm text-ink" style={{ borderColor: "var(--series-2)", background: "rgba(217, 89, 38, 0.08)" }}>
          When this pool launched, its token&apos;s developer had already pulled the liquidity from{" "}
          <span className="num">{fmtNum(priorPulls)}</span> other tracked pool{priorPulls === 1 ? "" : "s"}.{" "}
          <Link href="/pullers" className="underline hover:text-ink-2">
            Pools from such developers
          </Link>{" "}
          have been pulled far more often. This is a record of past behavior, not a verdict on this pool.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-x-6 gap-y-6 rounded-lg border border-line bg-surface px-4 py-5 sm:px-5 md:grid-cols-3 lg:grid-cols-6">
        <Stat
          label="Verifiable liquidity"
          value={fmtUsd(latest?.quoteLiquidityUsd)}
          note={latest?.quoteBalance !== null && latest?.quoteBalance !== undefined ? `${fmtNum(latest.quoteBalance, 2)} ${quoteSym} on the quote side` : undefined}
        />
        <Stat label="Reported reserve" value={fmtUsd(latest?.reserveUsd)} note={quoteShare !== null ? `quote side is ${quoteShare.toFixed(0)}% of it` : undefined} />
        <Stat
          label="24h volume"
          value={fmtUsd(latest?.volumeH24Usd)}
          note={vlr.ok ? `${fmtRatio(vlr.value)} its liquidity` : vlr.reason === "zero_base" ? "liquidity too small for a volume ratio" : REASON_TEXT[vlr.reason]}
        />
        <Stat
          label="Kept since first seen"
          value={retention.ok ? fmtPct(retention.value, { digits: 0 }) : "–"}
          note={retention.ok ? `of ${fmtNum(num(pool.initial_quote_balance), 2)} ${quoteSym}` : REASON_TEXT[retention.reason]}
        />
        <Stat label="Age" value={age.ok ? fmtAge(age.value.hours) : "–"} note={pool.entry_lag_hours !== null ? `first seen ${fmtAge(num(pool.entry_lag_hours))} after creation` : undefined} />
        <Stat label="State now" value={<StateBadge state={pool.state_now} />} note={latestRaw ? `reading ${fmtDateTime(latestRaw.observed_at)}` : "no readings"} />
      </dl>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Panel className="lg:col-span-2" title="Pool Health Analysis" subtitle="Each finding names the data and window behind it. None of them means the pool is safe.">
          <ul className="space-y-3">
            {labels.map((l) => (
              <li key={l.label} className="border-l-2 border-line-strong pl-3">
                <div className="text-sm font-medium text-ink">{LABEL_TEXT[l.label]}</div>
                <div className="text-xs leading-relaxed text-ink-2">{l.evidence}</div>
              </li>
            ))}
          </ul>
          {pool.state_now === "DRAINED" && (
            <div className="mt-4 rounded-md border border-line-strong bg-surface-2 px-3 py-2.5 text-sm">
              <div className="font-medium text-ink">
                {pool.drain_cause === "lp_removal"
                  ? "Drained by the liquidity provider"
                  : pool.drain_cause === "sell_off"
                    ? "Drained by selling"
                    : "Drain cause not determined"}
              </div>
              <div className="mt-0.5 text-xs leading-relaxed text-ink-2">
                {pool.drain_cause === "lp_removal" && (
                  <>
                    {fmtNum(num(pool.remove_count))} remove event{Number(pool.remove_count) === 1 ? "" : "s"} took out {fmtNum(num(pool.removed_quote), 2)} {quoteSym}
                    {pool.initial_quote_balance ? ` (it opened with ${fmtNum(num(pool.initial_quote_balance), 2)})` : ""}. First removal{" "}
                    {fmtAge(num(pool.minutes_to_first_remove) !== null ? Number(pool.minutes_to_first_remove) / 60 : null)} after creation, at{" "}
                    {fmtDateTime(pool.first_remove_at)}.
                  </>
                )}
                {pool.drain_cause === "sell_off" && "Liquidity events were checked after the drop and show no provider withdrawal of that size."}
                {pool.drain_cause === "undetermined" && "This DEX has no liquidity events in the API, or they have not been checked yet."}
              </div>
            </div>
          )}
          <h3 className="mt-6 mb-2 text-xs text-muted">Change in quote-side balance ({quoteSym})</h3>
          <table className="w-full text-sm">
            <tbody>
              {windows.map((w) => (
                <tr key={w.label} className="border-b border-line last:border-0">
                  <td className="py-1.5 text-ink-2">{w.label}</td>
                  <td className="py-1.5 text-right">{w.r.ok ? <Delta value={w.r.value.percent} /> : <span className="text-xs text-muted">{REASON_TEXT[w.r.reason]}</span>}</td>
                </tr>
              ))}
              <tr>
                <td className="py-1.5 text-ink-2">Decay, 7-day trend</td>
                <td className="py-1.5 text-right">
                  {decay.ok ? (
                    <span title={`${decay.value.points} points, r² ${decay.value.r2.toFixed(2)}`}>
                      <Delta value={decay.value.percentPerDay} suffix="%/day" />
                    </span>
                  ) : (
                    <span className="text-xs text-muted">{REASON_TEXT[decay.reason]}</span>
                  )}
                </td>
              </tr>
            </tbody>
          </table>
          <h3 className="mt-6 mb-2 text-xs text-muted">Survival horizons (from creation)</h3>
          <table className="w-full text-sm">
            <tbody>
              {(
                [
                  ["24 hours", pool.state_24h, pool.retention_24h_pct],
                  ["7 days", pool.state_7d, pool.retention_7d_pct],
                  ["30 days", pool.state_30d, pool.retention_30d_pct],
                ] as const
              ).map(([h, s, r]) => (
                <tr key={h} className="border-b border-line last:border-0">
                  <td className="py-1.5 text-ink-2">{h}</td>
                  <td className="py-1.5">{s ? <StateBadge state={s} /> : <span className="text-xs text-muted">–</span>}</td>
                  <td className="num py-1.5 text-right text-ink-2">{r !== null && r !== undefined ? `${Number(r).toFixed(0)}% kept` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <SourceLine>{STATE_META.UNKNOWN.help}: shown as Unknown, never as dead.</SourceLine>
        </Panel>

        <div className="grid gap-6 lg:col-span-3">
          <Panel title={`Quote-side balance (${quoteSym})`} subtitle="The liquidity measure used for change, retention and decay. Unaffected by the SOL price.">
            {series.length > 1 ? <TimeArea data={series} y="bal" yLabel={quoteSym} format="amount" /> : <Empty>Needs at least two readings.</Empty>}
          </Panel>
          <Panel title="Verifiable liquidity (USD)" subtitle="Same quote side, valued in USD at each reading.">
            {series.length > 1 ? <TimeArea data={series} y="usd" yLabel="USD" format="usd" color="var(--series-3)" /> : <Empty>Needs at least two readings.</Empty>}
          </Panel>
        </div>

        <Panel className="lg:col-span-3" title="24h volume at each reading">
          {series.length > 1 ? <TimeArea data={series} y="vol" yLabel="USD" format="usd" color="var(--series-2)" height={180} /> : <Empty>Needs at least two readings.</Empty>}
        </Panel>
        <Panel className="lg:col-span-2" title={`${pool.base_symbol ?? "Base token"} price (USD)`}>
          {series.length > 1 ? <TimeArea data={series} y="price" yLabel="USD" format="price" color="var(--series-4)" height={180} /> : <Empty>Needs at least two readings.</Empty>}
        </Panel>

        <Panel className="lg:col-span-5" title="Developer and token" subtitle="From the CoinGecko token info endpoint. None of these signals says the pool is safe.">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3 lg:grid-cols-6">
            <Stat
              label="Developer wallet"
              value={
                pool.developer_address ? (
                  <Link href={`/pools?dev=${pool.developer_address}&sort=age&dir=asc`} className="text-base hover:underline" title={pool.developer_address}>
                    {shortAddr(pool.developer_address)}
                  </Link>
                ) : (
                  "–"
                )
              }
              note={pool.developer_address ? undefined : "not reported by the API"}
            />
            <Stat label="Pulls before launch" value={priorPulls === null ? "–" : fmtNum(priorPulls)} note="by this developer, in tracked pools" />
            <Stat
              label="Other tracked pools"
              value={devHistory ? fmtNum(devHistory.otherPools) : "–"}
              note={devHistory ? `${fmtNum(devHistory.otherPulled)} pulled so far` : undefined}
            />
            <Stat
              label="Who pulled here"
              value={pool.puller_address ? <span className="text-base">{shortAddr(pool.puller_address)}</span> : "–"}
              note={pool.puller_is_developer === true ? "the developer" : pool.puller_is_developer === false ? "not the developer" : pool.puller_address ? undefined : "no pull recorded"}
            />
            <Stat label="Holders" value={fmtNum(num(pool.base_holders))} note={pool.base_gt_score !== null ? `GT score ${Number(pool.base_gt_score).toFixed(0)}` : undefined} />
            <Stat
              label="Mint / freeze authority"
              value={<span className="text-base">{`${pool.base_mint_authority ?? "–"} / ${pool.base_freeze_authority ?? "–"}`}</span>}
              note={pool.base_dev_holding !== null ? `developer holds ${Number(pool.base_dev_holding).toFixed(2)}%` : undefined}
            />
          </dl>
        </Panel>

        <Panel className="lg:col-span-5" title="Liquidity events" subtitle="LP adds and removes, fetched when the quote side fell by half between readings. A large remove points to liquidity pulled by the provider; no remove means it was sold down.">
          {events.length ? (
            <div className="-mx-4 overflow-x-auto sm:mx-0">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs text-muted">
                    <th className="py-2 pl-4 pr-3 font-normal sm:pl-0">Time</th>
                    <th className="px-3 py-2 font-normal">Kind</th>
                    <th className="px-3 py-2 text-right font-normal">{quoteSym}</th>
                    <th className="px-3 py-2 text-right font-normal">Value</th>
                    <th className="px-3 py-2 font-normal">By</th>
                  </tr>
                </thead>
                <tbody className="num">
                  {events.map((e) => (
                    <tr key={e.tx_hash + e.block_timestamp} className="border-b border-line last:border-0">
                      <td className="py-2 pl-4 pr-3 text-ink-2 sm:pl-0">{fmtDateTime(e.block_timestamp)}</td>
                      <td className="px-3 py-2 font-sans text-ink">{e.kind}</td>
                      <td className="px-3 py-2 text-right text-ink-2">{fmtNum(num(e.quote_token_amount), 2)}</td>
                      <td className="px-3 py-2 text-right text-ink">{fmtUsd(num(e.value_usd))}</td>
                      <td className="px-3 py-2">
                        <a href={`https://solscan.io/tx/${e.tx_hash}`} target="_blank" rel="noreferrer" className="text-ink-2 underline hover:text-ink">
                          {shortAddr(e.from_address)}
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>No drain has triggered an event lookup for this pool.</Empty>
          )}
        </Panel>

        <Panel className="lg:col-span-5" title="Readings collected by PoolScope" subtitle={`${fmtNum(d.snapshots.length)} readings. After 7 days one reading per day is kept.`}>
          <div className="-mx-4 max-h-80 overflow-auto sm:mx-0">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="sticky top-0 bg-surface">
                <tr className="border-b border-line text-xs text-muted">
                  <th className="py-2 pl-4 pr-3 font-normal sm:pl-0">Observed</th>
                  <th className="px-3 py-2 text-right font-normal">{quoteSym}</th>
                  <th className="px-3 py-2 text-right font-normal">Liquidity</th>
                  <th className="px-3 py-2 text-right font-normal">Reserve</th>
                  <th className="px-3 py-2 text-right font-normal">24h vol</th>
                  <th className="px-3 py-2 text-right font-normal">Buys/Sells 24h</th>
                  <th className="px-3 py-2 font-normal">Source</th>
                </tr>
              </thead>
              <tbody className="num">
                {[...d.snapshots].reverse().map((s) => (
                  <tr key={String(s.observed_at)} className="border-b border-line last:border-0">
                    <td className="py-1.5 pl-4 pr-3 text-ink-2 sm:pl-0">{fmtDateTime(s.observed_at)}</td>
                    <td className="px-3 py-1.5 text-right text-ink">{fmtNum(num(s.quote_balance), 2)}</td>
                    <td className="px-3 py-1.5 text-right text-ink-2">{fmtUsd(num(s.quote_liquidity_usd))}</td>
                    <td className="px-3 py-1.5 text-right text-ink-2">{fmtUsd(num(s.reserve_usd))}</td>
                    <td className="px-3 py-1.5 text-right text-ink-2">{fmtUsd(num(s.volume_h24_usd))}</td>
                    <td className="px-3 py-1.5 text-right text-ink-2">
                      {s.buys_h24 ?? "–"}/{s.sells_h24 ?? "–"}
                    </td>
                    <td className="px-3 py-1.5 font-sans text-xs text-muted">{s.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <SourceLine>
            Tokens: {pool.base_symbol ?? "base"} <span className="num">{shortAddr(pool.base_token_address)}</span>
            {pool.base_cg_id ? (
              <>
                {" "}
                (<a href={`https://www.coingecko.com/en/coins/${pool.base_cg_id}`} className="underline" target="_blank" rel="noreferrer">listed on CoinGecko</a>)
              </>
            ) : null}{" "}
            / {quoteSym} <span className="num">{shortAddr(pool.quote_token_address)}</span>. Data: CoinGecko on-chain API.
          </SourceLine>
        </Panel>
      </div>
    </div>
  );
}
