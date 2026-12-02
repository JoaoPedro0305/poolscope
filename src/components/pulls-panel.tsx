import Link from "next/link";
import { KmChart } from "@/components/km-chart";
import { Empty, Panel, SourceLine } from "@/components/ui";
import { kaplanMeier, survivalAt } from "@/lib/analytics";
import { dexName, fmtAge, fmtNum } from "@/lib/format";
import { kmPoints, pickMaxHours } from "@/lib/km-points";
import type { DrainStats, PullerOverview } from "@/lib/queries";

const MILESTONES = [
  { min: 60, label: "1 hour" },
  { min: 360, label: "6 hours" },
  { min: 1440, label: "24 hours" },
];

export function PullsPanel({ stats, pullers }: { stats: DrainStats; pullers?: PullerOverview }) {
  const km = kaplanMeier(stats.observations);
  const maxHours = pickMaxHours(stats.observations);
  const data = kmPoints(stats.observations, maxHours);

  const { lp_removal, sell_off, undetermined } = stats.byCause;
  const pullShare = stats.drained ? (lp_removal / stats.drained) * 100 : null;

  return (
    <Panel
      title="Liquidity pulled by its own provider"
      subtitle="When a tracked pool drains, PoolScope reads its liquidity events to see whether the provider withdrew the money or traders sold it down."
    >
      {stats.tracked === 0 ? (
        <Empty>No pools tracked yet.</Empty>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div className="min-w-0 space-y-5">
            <p className="text-[15px] leading-relaxed text-ink-2">
              Of <span className="num text-ink">{fmtNum(stats.tracked)}</span> new pools that opened with at least $12.5k of real liquidity,{" "}
              <span className="num text-ink">{fmtNum(stats.drained)}</span> are already drained.{" "}
              {pullShare !== null && (
                <>
                  In <span className="num text-ink">{fmtNum(lp_removal)}</span> of them ({pullShare.toFixed(0)}%) the provider removed the liquidity;{" "}
                  <span className="num text-ink">{fmtNum(sell_off)}</span> were sold down and <span className="num text-ink">{fmtNum(undetermined)}</span> could not be
                  attributed.
                </>
              )}
            </p>
            {pullers && pullers.pullerWallets > 0 && (
              <p className="text-[15px] leading-relaxed text-ink-2">
                Those pulls came from <span className="num text-ink">{fmtNum(pullers.pullerWallets)}</span> wallets, and{" "}
                <span className="num text-ink">{fmtNum(pullers.walletsForHalf)}</span> of them account for half. In{" "}
                <span className="num text-ink">{fmtNum(pullers.pullerIsDeveloper)}</span> cases the wallet that pulled was the token&apos;s own developer.{" "}
                <Link href="/pullers" className="text-ink underline hover:text-ink-2">
                  See the serial pullers
                </Link>
                .
              </p>
            )}
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th className="py-1.5 pr-3 text-left font-normal">After creation</th>
                  <th className="px-3 py-1.5 text-right font-normal">Not yet pulled</th>
                  <th className="py-1.5 pl-3 text-right font-normal">Observed</th>
                </tr>
              </thead>
              <tbody className="num">
                {MILESTONES.map((m) => {
                  const s = survivalAt(km, m.min, stats.observations);
                  return (
                    <tr key={m.min} className="border-b border-line last:border-0">
                      <td className="py-1.5 pr-3 font-sans text-ink-2">{m.label}</td>
                      <td className="px-3 py-1.5 text-right text-ink">
                        {s && s.atRisk > 0 ? (
                          <>
                            {(s.survival * 100).toFixed(0)}%{" "}
                            <span className="text-xs text-muted">
                              ({(s.lower * 100).toFixed(0)}–{(s.upper * 100).toFixed(0)}%)
                            </span>
                          </>
                        ) : (
                          <span className="text-xs text-muted">no pools old enough yet</span>
                        )}
                      </td>
                      <td className="py-1.5 pl-3 text-right text-muted">{s ? fmtNum(s.atRisk) : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th className="py-1.5 pr-3 text-left font-normal">DEX</th>
                  <th className="px-3 py-1.5 text-right font-normal">Pools</th>
                  <th className="px-3 py-1.5 text-right font-normal">Pulled</th>
                  <th className="py-1.5 pl-3 text-right font-normal">Median time to pull</th>
                </tr>
              </thead>
              <tbody className="num">
                {stats.byDex.slice(0, 5).map((d) => (
                  <tr key={d.dex} className="border-b border-line last:border-0">
                    <td className="py-1.5 pr-3 font-sans text-ink-2">{dexName(d.dex)}</td>
                    <td className="px-3 py-1.5 text-right text-ink-2">{fmtNum(d.pools)}</td>
                    <td className="px-3 py-1.5 text-right text-ink">{fmtNum(d.pulled)}</td>
                    <td className="py-1.5 pl-3 text-right text-ink-2">{d.medianMinutesToPull === null ? "–" : fmtAge(d.medianMinutesToPull / 60)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="min-w-0">
            <h3 className="text-xs text-muted">Share of pools whose liquidity has not been pulled, by time since creation</h3>
            <KmChart series={[{ label: "All tracked pools", color: "var(--series-2)", points: data }]} maxHours={maxHours} />
          </div>
        </div>
      )}
      <SourceLine>
        Kaplan–Meier estimate with delayed entry: each pool counts only from the moment PoolScope first saw it, and pools not yet pulled are censored at
        their latest reading, so young and old pools can be combined. Shaded band: 95% interval (Greenwood, log-log). A pull is the first LP remove event
        after first observation in a pool whose removals add up to at least half its initial quote balance. Source: CoinGecko liquidity_events.
      </SourceLine>
    </Panel>
  );
}
