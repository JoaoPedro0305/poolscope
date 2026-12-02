import Link from "next/link";
import { BucketBars, LiqVolScatter, StackedBars } from "@/components/charts";
import { Empty, PageHeader, Panel, SourceLine, Stat, STATE_META, STATE_ORDER, UpdatedNote } from "@/components/ui";
import { fmtNum, fmtUsd } from "@/lib/format";
import { PullsPanel } from "@/components/pulls-panel";
import { getDrainStats, getOverview, getPullerOverview, getRunInfo } from "@/lib/queries";

export const revalidate = 600;

export default async function OverviewPage() {
  const [o, run, drains, pullers] = await Promise.all([getOverview(), getRunInfo(), getDrainStats(), getPullerOverview(10)]);
  const tracked = o.ammPools + o.migratedPools;
  const stateTotal = STATE_ORDER.reduce((a, s) => a + (o.states[s] ?? 0), 0);
  const intakeTotals = o.intake.reduce(
    (a, r) => ({ accepted: a.accepted + r.accepted, rejected: a.rejected + r.belowFloor + r.imbalanced + r.quoteNotAllowed, imbalanced: a.imbalanced + r.imbalanced }),
    { accepted: 0, rejected: 0, imbalanced: 0 },
  );

  return (
    <div className="fade-in">
      <PageHeader
        title="Overview"
        lede={
          <>
            New Solana pools that opened with at least $12.5k of real quote-side liquidity, followed from the moment they
            appeared. Liquidity here is the SOL/USDC/USDT side of the pool, not the self-priced <code className="text-ink">reserve_in_usd</code>.
          </>
        }
        aside={<UpdatedNote at={run.finishedAt} status={run.status} />}
      />

      <dl className="grid grid-cols-2 gap-x-6 gap-y-6 rounded-lg border border-line bg-surface px-4 py-5 sm:px-5 md:grid-cols-3 lg:grid-cols-6">
        <Stat label="Pools tracked" value={fmtNum(tracked)} note={`${fmtNum(o.curvePools)} launchpad curves sampled`} />
        <Stat label="Verifiable liquidity" value={fmtUsd(o.verifiableLiquidityUsd)} note="quote side, latest reading" />
        <Stat label="Reported 24h volume" value={fmtUsd(o.volumeH24Usd)} note="as the API reports it, wash trading included" />
        <Stat label="Liquidity up >10%" value={fmtNum(o.growing)} note="vs ~24h earlier" />
        <Stat label="Liquidity down >10%" value={fmtNum(o.declining)} note={`${fmtNum(o.noChange24h)} without 24h history yet`} />
        <Stat label="Fast decay" value={fmtNum(o.highDecay)} note="≤ −20%/day over 7d, r² ≥ 0.5" />
      </dl>

      <div className="mt-6">
        <PullsPanel stats={drains} pullers={pullers} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Panel
          className="lg:col-span-3"
          title="What the filter let in"
          subtitle="Candidates from the CoinGecko megafilter (reserve ≥ $25k) per hour, by entry verdict. Rejected pools are never tracked."
        >
          {o.intake.length ? (
            <>
              <StackedBars
                data={o.intake}
                x="hour"
                xFormat="hour"
                series={[
                  { key: "accepted", label: "Accepted", color: "var(--series-1)" },
                  { key: "belowFloor", label: "Quote side < $12.5k", color: "var(--series-2)" },
                  { key: "imbalanced", label: "Quote side < 20% of reserve", color: "var(--series-3)" },
                  { key: "quoteNotAllowed", label: "Quote not SOL/USDC/USDT", color: "var(--series-4)" },
                ]}
              />
              <SourceLine>
                Last 72h: {fmtNum(intakeTotals.accepted)} accepted, {fmtNum(intakeTotals.rejected)} rejected (
                {fmtNum(intakeTotals.imbalanced)} for a quote side under 20% of reported reserve, the pattern of self-priced liquidity).
              </SourceLine>
            </>
          ) : (
            <Empty>No collection runs with entry verdicts yet.</Empty>
          )}
        </Panel>

        <Panel className="lg:col-span-2" title="State right now" subtitle="Each tracked pool, from its latest reading (≤ 13h old).">
          {stateTotal ? (
            <ul className="space-y-2.5">
              {STATE_ORDER.map((s) => {
                const c = o.states[s] ?? 0;
                const pct = stateTotal ? (c / stateTotal) * 100 : 0;
                return (
                  <li key={s} className="grid grid-cols-[110px_1fr_56px] items-center gap-3 text-sm">
                    <span className="flex items-center gap-1.5 text-ink-2">
                      <span aria-hidden="true" style={{ color: s === "UNKNOWN" ? "var(--muted)" : STATE_META[s].color }}>
                        {STATE_META[s].glyph}
                      </span>
                      {STATE_META[s].label}
                    </span>
                    <span className="h-2 overflow-hidden rounded-sm bg-surface-3">
                      <span
                        className={`block h-full rounded-sm ${s === "UNKNOWN" ? "hatch" : ""}`}
                        style={{ width: `${pct}%`, background: s === "UNKNOWN" ? undefined : STATE_META[s].color }}
                      />
                    </span>
                    <span className="num text-right text-ink">{fmtNum(c)}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty>No pools measured yet.</Empty>
          )}
          <SourceLine>
            State rules are in the <Link href="/docs" className="underline hover:text-ink-2">methodology</Link>. A pool missing from one API response is not
            counted as dead.
          </SourceLine>
        </Panel>

        <Panel className="lg:col-span-2" title="Pools by age" subtitle="Time since pool creation on-chain.">
          {o.ageBuckets.length ? <BucketBars data={o.ageBuckets} x="bucket" y="pools" yLabel="pools" /> : <Empty>No data yet.</Empty>}
        </Panel>

        <Panel className="lg:col-span-3" title="Pools by verifiable liquidity" subtitle="Quote-side USD at the latest reading. Entry required ≥ $12.5k; lower bins are pools that lost liquidity since.">
          {o.liquidityBuckets.length ? <BucketBars data={o.liquidityBuckets} x="bucket" y="pools" yLabel="pools" /> : <Empty>No data yet.</Empty>}
        </Panel>

        <Panel
          className="lg:col-span-5"
          title="24h volume against verifiable liquidity"
          subtitle="Log scales. Points far above the diagonal turn over their liquidity many times a day. High turnover is not by itself a sign of manipulation or risk."
        >
          {o.scatter.length ? <LiqVolScatter data={o.scatter} /> : <Empty>No pools with both values yet.</Empty>}
          <SourceLine>{fmtNum(o.scatter.length)} pools with volume and liquidity above zero. Hover a point for the pool.</SourceLine>
        </Panel>
      </div>

      {o.excluded > 0 && (
        <p className="mt-6 text-sm text-ink-2">
          {fmtNum(o.excluded)} pools that had been admitted were excluded later, when stricter checks found self-priced liquidity or an API
          liquidity value that did not match the pool&apos;s actual balance. They stay in the database with the reason and are left out of every
          number on this site.
        </p>
      )}
    </div>
  );
}
