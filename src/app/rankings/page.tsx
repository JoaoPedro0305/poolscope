import type { Metadata } from "next";
import Link from "next/link";
import { PoolTable, type Column } from "@/components/pool-table";
import { Empty, PageHeader, Panel, UpdatedNote } from "@/components/ui";
import { explorePools, ExploreParams, getRunInfo } from "@/lib/queries";

export const metadata: Metadata = { title: "Rankings" };
export const revalidate = 600;

const RANKINGS: {
  key: string;
  title: string;
  how: string;
  params: Partial<ExploreParams>;
  columns: Column[];
}[] = [
  {
    key: "liquidity",
    title: "Most verifiable liquidity",
    how: "Quote-side USD at the latest reading. Size is not safety: a deep pool can still be drained in one transaction.",
    params: { sort: "liquidity", dir: "desc" },
    columns: ["liquidity", "volume", "change24h", "age", "state"],
  },
  {
    key: "volume",
    title: "Most 24h volume",
    how: "Trading volume over the last 24 hours as reported at the latest reading.",
    params: { sort: "volume", dir: "desc" },
    columns: ["volume", "liquidity", "vlr", "age", "state"],
  },
  {
    key: "retention",
    title: "Best liquidity retention",
    how: "Quote-side balance now ÷ at first observation, for pools at least 24 hours old. Above 100% means liquidity was added.",
    params: { sort: "retention", dir: "desc", minAgeH: 24 },
    columns: ["retention", "liquidity", "change24h", "age", "state"],
  },
  {
    key: "least-decay",
    title: "Least decay",
    how: "Highest 7-day log-linear trend of the quote-side balance (needs ≥ 3 readings over ≥ 1.75 days). Positive means growing.",
    params: { sort: "decay", dir: "desc" },
    columns: ["decay", "liquidity", "retention", "age", "state"],
  },
  {
    key: "most-decay",
    title: "Most decay",
    how: "Lowest 7-day trend of the quote-side balance, in % per day. Hover the value for the fit quality on the pool page.",
    params: { sort: "decay", dir: "asc" },
    columns: ["decay", "liquidity", "retention", "age", "state"],
  },
  {
    key: "oldest-active",
    title: "Oldest pools still active",
    how: "Age since creation, among pools that still hold liquidity and traded in the last 24 hours.",
    params: { sort: "age", dir: "desc", state: "ACTIVE" },
    columns: ["age", "liquidity", "retention", "volume", "state"],
  },
  {
    key: "relative-activity",
    title: "Highest relative activity",
    how: "24h volume ÷ verifiable liquidity. High turnover is not evidence of manipulation on its own.",
    params: { sort: "vlr", dir: "desc", minLiq: 1000 },
    columns: ["vlr", "volume", "liquidity", "txs", "state"],
  },
];

export default async function RankingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const universe = sp.universe === "migrated" ? "migrated" : sp.universe === "amm" ? "amm" : undefined;
  const run = await getRunInfo();
  const lists = await Promise.all(
    RANKINGS.map(async (r) => {
      const p = ExploreParams.parse({ ...r.params, universe, page: 1 });
      const { rows } = await explorePools(p);
      return { ...r, rows: rows.slice(0, 10), p };
    }),
  );

  const toExplore = (p: ExploreParams) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(p)) if (v !== undefined && k !== "page") q.set(k, String(v));
    return `/pools?${q}`;
  };

  return (
    <div className="fade-in">
      <PageHeader
        title="Rankings"
        lede="Top ten by each measure. Every list says exactly what it sorts by; none of them is a risk score."
        aside={<UpdatedNote at={run.finishedAt} status={run.status} />}
      />
      <div className="mb-5 flex flex-wrap gap-2 text-sm">
        {[
          [undefined, "All tracked pools"],
          ["amm", "New AMM pools"],
          ["migrated", "Migrated from curves"],
        ].map(([u, label]) => (
          <Link
            key={label}
            href={u ? `/rankings?universe=${u}` : "/rankings"}
            className={`rounded-md border px-2.5 py-1 ${universe === u ? "border-line-strong bg-surface-3 text-ink" : "border-line text-ink-2 hover:text-ink"}`}
          >
            {label}
          </Link>
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        {lists.map((l) => (
          <Panel
            key={l.key}
            title={l.title}
            subtitle={l.how}
            action={
              <Link href={toExplore(l.p)} className="shrink-0 text-xs text-ink-2 underline hover:text-ink">
                Full list
              </Link>
            }
          >
            {l.rows.length ? <PoolTable rows={l.rows} columns={l.columns} rank={1} /> : <Empty>Not enough data for this ranking yet.</Empty>}
          </Panel>
        ))}
      </div>
    </div>
  );
}
