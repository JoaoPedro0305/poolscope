import type { Metadata } from "next";
import Link from "next/link";
import { COMPARE_COLORS, CompareChart } from "@/components/compare-chart";
import { Delta, Empty, PageHeader, Panel, SourceLine, StateBadge } from "@/components/ui";
import { comparePools } from "@/lib/analytics";
import { dexName, fmtAge, fmtPct, fmtRatio, fmtUsd } from "@/lib/format";
import { explorePools, ExploreParams, getCompare, MAX_COMPARE } from "@/lib/queries";

export const metadata: Metadata = { title: "Compare" };
export const dynamic = "force-dynamic";

const field = "rounded-md border border-line bg-surface-2 px-2.5 py-1.5 text-sm text-ink placeholder:text-muted focus:border-line-strong focus:outline-none";

export default async function ComparePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const selected = ([] as string[]).concat(sp.a ?? []).filter(Boolean).slice(0, MAX_COMPARE);
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 64) : "";
  const [{ rows, series }, suggestions] = await Promise.all([
    getCompare(selected),
    q ? explorePools(ExploreParams.parse({ q, sort: "liquidity", page: 1 })).then((r) => r.rows.slice(0, 8)) : Promise.resolve([]),
  ]);

  const hrefWith = (list: string[]) => (list.length ? `/compare?${list.map((a) => `a=${a}`).join("&")}` : "/compare");
  const cmp = comparePools(
    rows.map((r) => ({
      address: r.address,
      name: r.name,
      dexId: r.dexId,
      ageDays: r.ageHours === null ? null : r.ageHours / 24,
      quoteLiquidityUsd: r.quoteLiquidityUsd,
      volumeH24Usd: r.volumeH24Usd,
      retentionPct: r.retentionPct,
      change24hPct: r.change24hPct,
      vlr: r.vlr,
    })),
  );

  // Saldo da cotação indexado a 100 na primeira observação de cada pool
  const chartSeries = rows.map((r) => {
    const pts = series.filter((s) => s.address === r.address && s.bal !== null && s.bal > 0);
    const base = pts[0]?.bal ?? null;
    return { label: r.name ?? r.address.slice(0, 6), points: base ? pts.map((p) => ({ t: p.t, v: (p.bal! / base) * 100 })) : [] };
  });

  const metricRows: { label: string; get: (i: number) => React.ReactNode; key?: keyof (typeof cmp.ranks)[string] }[] = [
    { label: "DEX", get: (i) => dexName(rows[i].dexId) },
    { label: "Age", get: (i) => fmtAge(rows[i].ageHours), key: "ageDays" },
    { label: "Verifiable liquidity", get: (i) => fmtUsd(rows[i].quoteLiquidityUsd), key: "quoteLiquidityUsd" },
    { label: "Reported reserve", get: (i) => fmtUsd(rows[i].reserveUsd) },
    { label: "24h volume", get: (i) => fmtUsd(rows[i].volumeH24Usd), key: "volumeH24Usd" },
    { label: "Volume / liquidity", get: (i) => fmtRatio(rows[i].vlr), key: "vlr" },
    { label: "Liquidity change, 24h", get: (i) => <Delta value={rows[i].change24hPct} />, key: "change24hPct" },
    { label: "Kept since first seen", get: (i) => fmtPct(rows[i].retentionPct, { digits: 0 }), key: "retentionPct" },
    { label: "Decay, 7-day trend", get: (i) => (rows[i].decay7d === null ? "–" : <Delta value={rows[i].decay7d} suffix="%/d" />) },
    { label: "Trades, 24h", get: (i) => rows[i].txsH24 ?? "–" },
    { label: "State now", get: (i) => <StateBadge state={rows[i].stateNow} /> },
    { label: "Tokens", get: (i) => `${rows[i].baseSymbol ?? "?"} / ${rows[i].quoteSymbol ?? "?"}` },
  ];

  return (
    <div className="fade-in">
      <PageHeader title="Compare" lede={`Put up to ${MAX_COMPARE} tracked pools side by side. Ranks in grey show where each pool stands among the selected ones.`} />

      <Panel title="Pools" subtitle="Search by name or paste a pool or token address.">
        <div className="flex flex-wrap gap-2">
          {rows.map((r, i) => (
            <span key={r.address} className="inline-flex items-center gap-2 rounded-md border border-line-strong bg-surface-2 px-2.5 py-1 text-sm">
              <span className="inline-block h-0.5 w-3" style={{ background: COMPARE_COLORS[i] }} />
              <Link href={`/pools/${r.address}`} className="text-ink hover:underline">
                {r.name ?? r.address.slice(0, 6)}
              </Link>
              <Link href={hrefWith(selected.filter((a) => a !== r.address))} className="text-muted hover:text-ink" aria-label={`Remove ${r.name}`}>
                ×
              </Link>
            </span>
          ))}
          {!rows.length && <span className="text-sm text-muted">No pools selected.</span>}
        </div>
        {selected.length < MAX_COMPARE && (
          <form method="get" action="/compare" className="mt-4 flex flex-wrap gap-2">
            {selected.map((a) => (
              <input key={a} type="hidden" name="a" value={a} />
            ))}
            <input name="q" defaultValue={q} placeholder="Pool name or address" className={`${field} w-full max-w-sm`} />
            <button type="submit" className="rounded-md border border-line-strong px-3 py-1.5 text-sm text-ink hover:bg-surface-3">
              Search
            </button>
          </form>
        )}
        {q && (
          <ul className="mt-3 divide-y divide-line rounded-md border border-line">
            {suggestions.length ? (
              suggestions.map((s) => (
                <li key={s.address} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span>
                    <span className="text-ink">{s.name}</span> <span className="text-xs text-muted">{dexName(s.dexId)} · {fmtUsd(s.quoteLiquidityUsd)}</span>
                  </span>
                  {selected.includes(s.address) ? (
                    <span className="text-xs text-muted">added</span>
                  ) : (
                    <Link href={hrefWith([...selected, s.address])} className="text-xs text-ink-2 underline hover:text-ink">
                      Add
                    </Link>
                  )}
                </li>
              ))
            ) : (
              <li className="px-3 py-2 text-sm text-muted">No tracked pool matches “{q}”.</li>
            )}
          </ul>
        )}
      </Panel>

      {rows.length > 0 && (
        <>
          <Panel className="mt-6" title="Quote-side balance, indexed" subtitle="100 = each pool's first reading. One scale for all pools, so a drop reads the same whatever the pool size.">
            {chartSeries.some((s) => s.points.length > 1) ? <CompareChart series={chartSeries} /> : <Empty>Needs at least two readings per pool.</Empty>}
          </Panel>
          <Panel className="mt-6" title="Side by side">
            <div className="-mx-4 overflow-x-auto sm:mx-0">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs text-muted">
                    <th className="py-2 pl-4 pr-3 font-normal sm:pl-0">Measure</th>
                    {rows.map((r, i) => (
                      <th key={r.address} className="px-3 py-2 font-normal">
                        <span className="inline-flex items-center gap-1.5 text-ink">
                          <span className="inline-block h-0.5 w-3" style={{ background: COMPARE_COLORS[i] }} />
                          {r.name ?? r.address.slice(0, 6)}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {metricRows.map((m) => (
                    <tr key={m.label} className="border-b border-line last:border-0">
                      <td className="py-2 pl-4 pr-3 text-ink-2 sm:pl-0">{m.label}</td>
                      {rows.map((r, i) => {
                        const rank = m.key ? cmp.ranks[r.address]?.[m.key] : null;
                        return (
                          <td key={r.address} className="num px-3 py-2 text-ink">
                            {m.get(i)}
                            {rank && rows.length > 1 ? <span className="ml-1.5 text-[11px] text-muted">#{rank}</span> : null}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <SourceLine>Rank #1 is the highest value among the selected pools. A missing value is shown as “–” and not ranked.</SourceLine>
          </Panel>
        </>
      )}
    </div>
  );
}
