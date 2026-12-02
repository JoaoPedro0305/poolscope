import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHeader, Panel, SourceLine, Stat, StateBadge, UpdatedNote } from "@/components/ui";
import { dexName, fmtAge, fmtAgo, fmtNum, fmtUsd, shortAddr } from "@/lib/format";
import { getLiveWarnings, getRunInfo } from "@/lib/queries";

export const metadata: Metadata = { title: "Live Warnings" };
export const revalidate = 120;

export default async function LivePage() {
  const [w, run] = await Promise.all([getLiveWarnings(), getRunInfo()]);
  const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toFixed(0)}%` : "–");

  return (
    <div className="fade-in">
      <PageHeader
        title="Live Warnings"
        lede="New pools that still hold liquidity right now, launched by a developer who has already pulled liquidity from other pools. The warning is known the minute the pool appears; what happened to the last ones is below."
        aside={<UpdatedNote at={run.finishedAt} status={run.status} />}
      />

      <dl className="grid grid-cols-2 gap-x-6 gap-y-6 rounded-lg border border-line bg-surface px-4 py-5 sm:px-5 md:grid-cols-4">
        <Stat label="Live now" value={fmtNum(w.live.length)} note="flagged pools still holding liquidity" />
        <Stat label="Flagged launches, last 24h" value={fmtNum(w.last24h.launched)} note="developer had pulled before" />
        <Stat
          label="Already pulled"
          value={pct(w.last24h.pulled, w.last24h.launched)}
          note={`${fmtNum(w.last24h.pulled)} of ${fmtNum(w.last24h.launched)} flagged launches`}
        />
        <Stat
          label="Pulled, developers with no earlier pull"
          value={pct(w.baseline24h.pulled, w.baseline24h.launched)}
          note={`${fmtNum(w.baseline24h.pulled)} of ${fmtNum(w.baseline24h.launched)} launches, same 24h`}
        />
      </dl>

      <Panel className="mt-6" title="Flagged pools still holding liquidity" subtitle="Newest first. A flag is a record of the developer's past pulls, not a verdict on this pool.">
        {w.live.length ? (
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th className="py-2 pl-4 pr-3 font-normal sm:pl-0">Pool</th>
                  <th className="px-3 py-2 text-right font-normal">Age</th>
                  <th className="px-3 py-2 text-right font-normal">Liquidity</th>
                  <th className="px-3 py-2 text-right font-normal">24h vol</th>
                  <th className="px-3 py-2 text-right font-normal">Developer&apos;s earlier pulls</th>
                  <th className="px-3 py-2 font-normal">State</th>
                </tr>
              </thead>
              <tbody>
                {w.live.map((r) => (
                  <tr key={r.address} className="border-b border-line last:border-0 hover:bg-surface-2">
                    <td className="py-2.5 pl-4 pr-3 sm:pl-0">
                      <Link href={`/pools/${r.address}`} className="font-medium text-ink hover:underline">
                        {r.name ?? shortAddr(r.address)}
                      </Link>
                      <div className="text-xs text-muted">{dexName(r.dexId)}</div>
                    </td>
                    <td className="num px-3 py-2.5 text-right text-ink">{fmtAge(r.ageMinutes / 60)}</td>
                    <td className="num px-3 py-2.5 text-right text-ink">{fmtUsd(r.quoteLiquidityUsd)}</td>
                    <td className="num px-3 py-2.5 text-right text-ink-2">{fmtUsd(r.volumeH24Usd)}</td>
                    <td className="num px-3 py-2.5 text-right">
                      {r.developer ? (
                        <Link href={`/pools?dev=${r.developer}&sort=age&dir=asc`} className="hover:underline" style={{ color: "var(--series-2)" }}>
                          {fmtNum(r.devPriorPulls)}
                        </Link>
                      ) : (
                        fmtNum(r.devPriorPulls)
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <StateBadge state={r.state} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No flagged pool is holding liquidity right now.</Empty>
        )}
      </Panel>

      <Panel className="mt-6" title="What happened to the last flagged pools" subtitle="The 20 most recent pulls from pools whose developer had pulled before.">
        {w.recentPulls.length ? (
          <ul className="divide-y divide-line">
            {w.recentPulls.map((r) => (
              <li key={r.address} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-sm">
                <span>
                  <Link href={`/pools/${r.address}`} className="font-medium text-ink hover:underline">
                    {r.name ?? shortAddr(r.address)}
                  </Link>{" "}
                  <span className="text-xs text-muted">{dexName(r.dexId)}</span>
                </span>
                <span className="num text-ink-2">
                  pulled {r.minutesToPull === null ? "" : `${fmtAge(r.minutesToPull / 60)} after launch`}
                  {r.removedQuote !== null ? ` · ${fmtNum(r.removedQuote, r.removedQuote < 100 ? 2 : 0)} ${r.quoteSymbol ?? ""} out` : ""}
                  <span className="text-muted"> · {fmtAgo(r.pulledAt)} · dev had {fmtNum(r.devPriorPulls)} earlier</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No flagged pull recorded yet.</Empty>
        )}
        <SourceLine>
          Flag: the token&apos;s developer (CoinGecko token info) had pulled liquidity from another tracked pool before this pool was created. Pull: remove
          events adding up to at least half the opening quote balance (CoinGecko liquidity_events). Updated every 10 minutes.
        </SourceLine>
      </Panel>
    </div>
  );
}
