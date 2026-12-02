import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHeader, Panel, SourceLine, STATE_META, STATE_ORDER, UpdatedNote } from "@/components/ui";
import { dexName, fmtNum, fmtPct } from "@/lib/format";
import { getCohorts, getDexesWithPools, getRunInfo, HORIZONS, MAX_ENTRY_LAG_HOURS, type CohortRow, type Horizon } from "@/lib/queries";

export const metadata: Metadata = { title: "Survival Analysis" };
export const revalidate = 600;

const HORIZON_MS: Record<Horizon, number> = { "24h": 86_400_000, "7d": 7 * 86_400_000, "30d": 30 * 86_400_000 };

function pendingDate(day: string, h: Horizon) {
  // a coorte inteira passa do horizonte no fim do dia + h
  const end = new Date(`${day}T23:59:59Z`).getTime() + HORIZON_MS[h];
  return new Date(end).toISOString().slice(0, 10);
}

function StateStack({ counts }: { counts: Record<string, number> }) {
  const total = STATE_ORDER.reduce((a, s) => a + (counts[s] ?? 0), 0);
  if (!total) return null;
  return (
    <div className="mt-1.5 flex h-1.5 w-full gap-[2px] overflow-hidden rounded-sm" role="img" aria-label={STATE_ORDER.map((s) => `${STATE_META[s].label} ${counts[s] ?? 0}`).join(", ")}>
      {STATE_ORDER.map((s) =>
        counts[s] ? (
          <span
            key={s}
            className={s === "UNKNOWN" ? "hatch" : ""}
            style={{ flexGrow: counts[s], background: s === "UNKNOWN" ? undefined : STATE_META[s].color }}
            title={`${STATE_META[s].label}: ${counts[s]}`}
          />
        ) : null,
      )}
    </div>
  );
}

function HorizonCell({ row, h }: { row: CohortRow; h: Horizon }) {
  const c = row.horizons[h];
  const notReached = c.counts.NOT_REACHED ?? 0;
  if (c.summary === null) {
    return (
      <td className="px-3 py-3 align-top">
        {notReached > 0 ? (
          <span className="text-xs text-muted">Pending until {pendingDate(row.day, h)}</span>
        ) : (
          <span className="text-xs text-muted">Not enough observations</span>
        )}
      </td>
    );
  }
  const s = c.summary;
  return (
    <td className="px-3 py-3 align-top">
      <div className="flex items-baseline gap-2">
        <span className="num text-base text-ink">{fmtPct(s.survivalRate * 100, { digits: 0 })}</span>
        <span className="num text-xs text-muted">
          {fmtPct(s.ci95[0] * 100, { digits: 0 })}–{fmtPct(s.ci95[1] * 100, { digits: 0 })}
        </span>
      </div>
      <div className="num mt-0.5 text-xs text-muted">
        {fmtNum(s.counts.ACTIVE)} of {fmtNum(s.evaluable)} active
        {c.medianRetention !== null ? ` · median kept ${fmtPct(c.medianRetention, { digits: 0 })}` : ""}
      </div>
      <StateStack counts={c.counts} />
      {notReached > 0 && <div className="mt-1 text-[11px] text-muted">{fmtNum(notReached)} pools not yet at {h}</div>}
    </td>
  );
}

export default async function SurvivalPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const dexes = await getDexesWithPools();
  const dex = sp.dex && dexes.some((d) => d.dex === sp.dex) ? sp.dex : null;
  const [cohorts, run] = await Promise.all([getCohorts({ dex }), getRunInfo()]);

  return (
    <div className="fade-in">
      <PageHeader
        title="Survival Analysis"
        lede={
          <>
            Pools grouped by the UTC day they were created, then checked at 24 hours, 7 days and 30 days after creation. A pool survives a horizon
            if it still holds real quote-side liquidity and traded at least once in the previous 24 hours.
          </>
        }
        aside={<UpdatedNote at={run.finishedAt} status={run.status} />}
      />

      <div className="mb-5 flex flex-wrap items-center gap-2 text-sm">
        <span className="mr-1 text-muted">DEX</span>
        <Link href="/survival" className={`rounded-md border px-2.5 py-1 ${!dex ? "border-line-strong bg-surface-3 text-ink" : "border-line text-ink-2 hover:text-ink"}`}>
          All
        </Link>
        {dexes.map((d) => (
          <Link
            key={d.dex}
            href={`/survival?dex=${d.dex}`}
            className={`rounded-md border px-2.5 py-1 ${dex === d.dex ? "border-line-strong bg-surface-3 text-ink" : "border-line text-ink-2 hover:text-ink"}`}
          >
            {dexName(d.dex)} <span className="num text-muted">{d.pools}</span>
          </Link>
        ))}
      </div>

      <Panel
        title="Cohorts"
        subtitle={`Survival = active ÷ (cohort − unknown − not yet reached − migrated), with a 95% Wilson interval. Only pools first observed within ${MAX_ENTRY_LAG_HOURS}h of creation are counted, so "initial liquidity" is close to the real start.`}
      >
        {cohorts.length ? (
          <div className="-mx-4 overflow-x-auto sm:-mx-5">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th className="px-3 py-2 pl-4 font-normal sm:pl-5">Created (UTC)</th>
                  <th className="px-3 py-2 font-normal">Pools</th>
                  {HORIZONS.map((h) => (
                    <th key={h} className="px-3 py-2 font-normal">
                      Survival at {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cohorts.map((row) => (
                  <tr key={row.day} className="border-b border-line last:border-0">
                    <td className="num px-3 py-3 pl-4 align-top text-ink sm:pl-5">{row.day}</td>
                    <td className="num px-3 py-3 align-top text-ink-2">{fmtNum(row.size)}</td>
                    {HORIZONS.map((h) => (
                      <HorizonCell key={h} row={row} h={h} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No cohort has pools that were first seen within {MAX_ENTRY_LAG_HOURS}h of creation yet.</Empty>
        )}
        <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink-2">
          {STATE_ORDER.map((s) => (
            <li key={s} className="flex items-center gap-1.5" title={STATE_META[s].help}>
              <span className={`inline-block h-2 w-3 rounded-sm ${s === "UNKNOWN" ? "hatch" : ""}`} style={{ background: s === "UNKNOWN" ? undefined : STATE_META[s].color }} />
              {STATE_META[s].label}
            </li>
          ))}
        </ul>
      </Panel>

      <Panel
        className="mt-6"
        title="Why the cohorts start on December 1"
        subtitle="Public pool listings drop dead pools, so a cohort assembled from them after the fact looks healthier than it was."
      >
        <div className="grid gap-6 md:grid-cols-[1fr_1.1fr]">
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[360px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th className="py-2 pl-4 pr-3 font-normal sm:pl-0">2h creation window, age</th>
                  <th className="px-3 py-2 text-right font-normal">Listed</th>
                  <th className="px-3 py-2 text-right font-normal">Reserve &lt; $100</th>
                  <th className="px-3 py-2 text-right font-normal">Median reserve</th>
                </tr>
              </thead>
              <tbody className="num">
                {[
                  ["6 hours", 274, 225, "$0"],
                  ["7 days", 149, 100, "$1"],
                  ["14 days", 30, 8, "$1,436"],
                  ["30 days", 10, 1, "$1,647"],
                ].map(([age, listed, low, med]) => (
                  <tr key={String(age)} className="border-b border-line last:border-0">
                    <td className="py-2 pl-4 pr-3 font-sans text-ink-2 sm:pl-0">{age}</td>
                    <td className="px-3 py-2 text-right text-ink">{listed}</td>
                    <td className="px-3 py-2 text-right text-ink-2">{low}</td>
                    <td className="px-3 py-2 text-right text-ink-2">{med}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-3 text-sm leading-relaxed text-ink-2">
            <p>
              We counted PumpSwap pools that the CoinGecko megafilter returns for a 2-hour creation window at different ages. A window that is 6
              hours old lists 274 pools, most already empty. The same-sized window 30 days back lists 10, and nearly all of those still hold money.
            </p>
            <p>
              Build a 30-day cohort from that listing and it shows the few that remained visible. PoolScope instead records every qualifying pool when
              it appears and keeps reading it, so the 30-day rate for the December 1 cohort only exists from December 31. Until then it shows as
              pending, not as an estimate.
            </p>
          </div>
        </div>
        <SourceLine>Measured 2026-12-02 with scripts/probe-backfill.mts (megafilter, dexes=pumpswap, pool_created_hour_min/max).</SourceLine>
      </Panel>
    </div>
  );
}
