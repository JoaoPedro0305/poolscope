import Link from "next/link";
import { Delta, StateBadge } from "@/components/ui";
import { dexName, fmtAge, fmtRatio, fmtUsd } from "@/lib/format";
import type { PoolListRow } from "@/lib/queries";

export type Column = "liquidity" | "volume" | "change24h" | "retention" | "decay" | "vlr" | "age" | "state" | "txs";

const HEAD: Record<Column, { label: string; title: string; sortKey?: string }> = {
  liquidity: { label: "Liquidity", title: "Verifiable liquidity: quote side (SOL/USDC/USDT) in USD, latest reading", sortKey: "liquidity" },
  volume: { label: "24h vol", title: "24h trading volume (USD)", sortKey: "volume" },
  change24h: { label: "Δ liq 24h", title: "Change in quote-side balance vs the reading ~24h earlier", sortKey: "change24h" },
  retention: { label: "Kept", title: "Quote-side balance now ÷ at first observation", sortKey: "retention" },
  decay: { label: "Decay 7d", title: "Log-linear trend of quote-side balance over 7 days, % per day", sortKey: "decay" },
  vlr: { label: "Vol/Liq", title: "24h volume ÷ verifiable liquidity", sortKey: "vlr" },
  age: { label: "Age", title: "Time since pool creation", sortKey: "age" },
  state: { label: "State", title: "State from the latest reading" },
  txs: { label: "Txs 24h", title: "Buys + sells in the last 24h" },
};

export function PoolTable({
  rows,
  columns,
  sortHref,
  sort,
  dir,
  rank,
}: {
  rows: PoolListRow[];
  columns: Column[];
  sortHref?: (key: string) => string;
  sort?: string;
  dir?: "asc" | "desc";
  rank?: number;
}) {
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[860px] text-left text-sm">
        <thead>
          <tr className="border-b border-line text-xs text-muted">
            {rank !== undefined && <th className="w-10 py-2 pl-4 pr-2 font-normal sm:pl-0">#</th>}
            <th className={`py-2 pr-3 font-normal ${rank === undefined ? "pl-4 sm:pl-0" : ""}`}>Pool</th>
            {columns.map((c) => {
              const h = HEAD[c];
              const active = h.sortKey && sort === h.sortKey;
              return (
                <th key={c} className="px-3 py-2 text-right font-normal" title={h.title}>
                  {h.sortKey && sortHref ? (
                    <Link href={sortHref(h.sortKey)} className={`inline-flex items-center gap-1 hover:text-ink ${active ? "text-ink" : ""}`}>
                      {h.label}
                      <span aria-hidden="true" className="w-2">
                        {active ? (dir === "asc" ? "↑" : "↓") : ""}
                      </span>
                    </Link>
                  ) : (
                    h.label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.address} className="border-b border-line last:border-0 hover:bg-surface-2">
              {rank !== undefined && <td className="num py-2.5 pl-4 pr-2 text-muted sm:pl-0">{rank + i}</td>}
              <td className={`py-2.5 pr-3 ${rank === undefined ? "pl-4 sm:pl-0" : ""}`}>
                <Link href={`/pools/${r.address}`} className="font-medium text-ink hover:underline">
                  {r.name ?? r.address.slice(0, 8)}
                </Link>
                <div className="text-xs text-muted">
                  {dexName(r.dexId)}
                  {r.universe === "migrated" ? " · migrated from curve" : r.universe === "curve_sample" ? " · curve sample" : ""}
                </div>
              </td>
              {columns.map((c) => (
                <td key={c} className="num px-3 py-2.5 text-right text-ink-2">
                  {c === "liquidity" && <span className="text-ink">{fmtUsd(r.quoteLiquidityUsd)}</span>}
                  {c === "volume" && fmtUsd(r.volumeH24Usd)}
                  {c === "change24h" && <Delta value={r.change24hPct} />}
                  {c === "retention" && (r.retentionPct === null ? "–" : `${r.retentionPct >= 1000 ? Math.round(r.retentionPct) : r.retentionPct.toFixed(0)}%`)}
                  {c === "decay" && (r.decay7d === null ? <span className="text-muted">–</span> : <Delta value={r.decay7d} suffix="%/d" />)}
                  {c === "vlr" && fmtRatio(r.vlr)}
                  {c === "age" && fmtAge(r.ageHours)}
                  {c === "txs" && (r.txsH24 ?? "–")}
                  {c === "state" && <StateBadge state={r.stateNow} />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
