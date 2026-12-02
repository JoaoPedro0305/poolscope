import type { Metadata } from "next";
import Link from "next/link";
import { KmChart } from "@/components/km-chart";
import { Empty, PageHeader, Panel, SourceLine, Stat, UpdatedNote } from "@/components/ui";
import { fmtAge, fmtDateTime, fmtNum, fmtUsd, shortAddr } from "@/lib/format";
import { kmMilestone, kmPoints, pickMaxHours } from "@/lib/km-points";
import { getDrainStats, getPullerOverview, getRunInfo, type DevGroup } from "@/lib/queries";

export const metadata: Metadata = { title: "Serial Pullers" };
export const revalidate = 600;

const GROUPS: { key: DevGroup; label: string; color: string; help: string }[] = [
  {
    key: "known_puller",
    label: "Developer had pulled before",
    color: "var(--series-2)",
    help: "At launch, the token's developer had already pulled liquidity from another tracked pool.",
  },
  {
    key: "no_history",
    label: "No earlier pull on record",
    color: "var(--series-1)",
    help: "The developer is known, with no earlier pull among the pools PoolScope tracks.",
  },
];

const MILESTONES = [
  { min: 60, label: "1 hour" },
  { min: 360, label: "6 hours" },
  { min: 1440, label: "24 hours" },
];

export default async function PullersPage() {
  const [p, drains, run] = await Promise.all([getPullerOverview(60), getDrainStats(), getRunInfo()]);
  const byGroup = Object.fromEntries(GROUPS.map((g) => [g.key, drains.observations.filter((o) => o.devGroup === g.key)]));
  const unknownCount = drains.observations.filter((o) => o.devGroup === "unknown").length;
  const maxHours = pickMaxHours(drains.observations);
  const series = GROUPS.map((g) => ({ label: g.label, color: g.color, points: kmPoints(byGroup[g.key], maxHours) }));
  const devShare = p.pullerIsDeveloper + p.pullerNotDeveloper > 0 ? (p.pullerIsDeveloper / (p.pullerIsDeveloper + p.pullerNotDeveloper)) * 100 : null;

  return (
    <div className="fade-in">
      <PageHeader
        title="Serial Pullers"
        lede="Most liquidity pulls on new Solana pools come from a small set of wallets that launch a token, wait, take the money out, and launch again. The wallet that pulls is almost always the token's own developer, which is known the moment the pool appears."
        aside={<UpdatedNote at={run.finishedAt} status={run.status} />}
      />

      <dl className="grid grid-cols-2 gap-x-6 gap-y-6 rounded-lg border border-line bg-surface px-4 py-5 sm:px-5 md:grid-cols-4">
        <Stat label="Pools pulled by their provider" value={fmtNum(p.pulledPools)} note="new AMM pools, since Dec 1" />
        <Stat label="Wallets behind those pulls" value={fmtNum(p.pullerWallets)} />
        <Stat label="Wallets that account for half" value={fmtNum(p.walletsForHalf)} note={`of ${fmtNum(p.pullerWallets)}`} />
        <Stat
          label="Puller is the token developer"
          value={devShare === null ? "–" : `${devShare.toFixed(1)}%`}
          note={`${fmtNum(p.pullerIsDeveloper)} of ${fmtNum(p.pullerIsDeveloper + p.pullerNotDeveloper)} with both known`}
        />
      </dl>

      <Panel
        className="mt-6"
        title="Does a developer's history predict the next pull?"
        subtitle="Share of pools whose liquidity has not been pulled, by time since creation, split by what was known about the developer when the pool launched."
      >
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <KmChart series={series} maxHours={maxHours} height={300} />
          </div>
          <div className="min-w-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th className="py-1.5 pr-3 text-left font-normal">Not yet pulled after</th>
                  {GROUPS.map((g) => (
                    <th key={g.key} className="px-2 py-1.5 text-right font-normal">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-block h-0.5 w-3" style={{ background: g.color }} />
                        {g.key === "known_puller" ? "Pulled before" : "No earlier pull"}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="num">
                {MILESTONES.map((m) => (
                  <tr key={m.min} className="border-b border-line last:border-0">
                    <td className="py-2 pr-3 font-sans text-ink-2">{m.label}</td>
                    {GROUPS.map((g) => {
                      const s = kmMilestone(byGroup[g.key], m.min);
                      return (
                        <td key={g.key} className="px-2 py-2 text-right text-ink">
                          {s && s.atRisk > 0 ? (
                            <>
                              {(s.survival * 100).toFixed(0)}%
                              <div className="text-[11px] text-muted">
                                {(s.lower * 100).toFixed(0)}–{(s.upper * 100).toFixed(0)}% · n {s.atRisk}
                              </div>
                            </>
                          ) : (
                            <span className="text-xs text-muted">not enough pools</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="mt-4 space-y-2 text-xs leading-relaxed text-ink-2">
              {GROUPS.map((g) => (
                <li key={g.key}>
                  <span className="text-ink">{g.label}</span> ({fmtNum(byGroup[g.key].length)} pools): {g.help}
                </li>
              ))}
              <li>
                {fmtNum(unknownCount)} pools whose developer the API does not report are left out of both curves.
              </li>
            </ul>
          </div>
        </div>
        <SourceLine>
          Kaplan–Meier with delayed entry, 95% Greenwood intervals; n is the number of pools under observation at that point. Developer:{" "}
          <code>developer_address</code> from the CoinGecko token info endpoint. A pull is a liquidity remove event that takes out at least half of the
          pool&apos;s opening quote balance. A developer&apos;s history only counts pulls that happened before the pool launched, so the split uses nothing
          from the future.
        </SourceLine>
      </Panel>

      <Panel className="mt-6" title="Wallets with two or more pulls" subtitle="Grouped by token developer. Each row links to the pools that wallet launched.">
        {p.wallets.length ? (
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th className="py-2 pl-4 pr-3 font-normal sm:pl-0">Wallet</th>
                  <th className="px-3 py-2 font-normal">Tokens it launched</th>
                  <th className="px-3 py-2 text-right font-normal">Pools</th>
                  <th className="px-3 py-2 text-right font-normal">Pulled</th>
                  <th className="px-3 py-2 text-right font-normal">Median time to pull</th>
                  <th className="px-3 py-2 text-right font-normal">Withdrawn</th>
                  <th className="px-3 py-2 font-normal">Last launch</th>
                </tr>
              </thead>
              <tbody>
                {p.wallets.map((w) => (
                  <tr key={w.wallet} className="border-b border-line last:border-0 hover:bg-surface-2">
                    <td className="py-2.5 pl-4 pr-3 sm:pl-0">
                      <Link href={`/pools?dev=${w.wallet}&sort=age&dir=asc`} className="num text-ink hover:underline" title={w.wallet}>
                        {shortAddr(w.wallet)}
                      </Link>
                      <a href={`https://solscan.io/account/${w.wallet}`} target="_blank" rel="noreferrer" className="ml-2 text-xs text-muted underline hover:text-ink-2">
                        Solscan
                      </a>
                    </td>
                    <td className="max-w-[260px] truncate px-3 py-2.5 text-ink-2" title={w.sampleNames.join(", ")}>
                      {w.sampleNames.join(", ")}
                    </td>
                    <td className="num px-3 py-2.5 text-right text-ink-2">{fmtNum(w.pools)}</td>
                    <td className="num px-3 py-2.5 text-right text-ink">{fmtNum(w.pulled)}</td>
                    <td className="num px-3 py-2.5 text-right text-ink-2">{w.medianMinutesToPull === null ? "–" : fmtAge(w.medianMinutesToPull / 60)}</td>
                    <td className="num px-3 py-2.5 text-right text-ink-2">{fmtUsd(w.withdrawnUsd)}</td>
                    <td className="num px-3 py-2.5 text-xs text-muted">{fmtDateTime(w.lastLaunch)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No wallet has pulled liquidity from two tracked pools yet.</Empty>
        )}
        <SourceLine>
          Withdrawn: total value of the wallet&apos;s remove events (both sides of the pool, USD at the time of each event), from CoinGecko
          liquidity_events. A wallet listed here has pulled liquidity; that is a record of what happened, not a claim about intent.
        </SourceLine>
      </Panel>
    </div>
  );
}
