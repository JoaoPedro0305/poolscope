import type { Metadata } from "next";
import Link from "next/link";
import { PoolTable } from "@/components/pool-table";
import { Empty, PageHeader, Panel, UpdatedNote } from "@/components/ui";
import { dexName, fmtNum } from "@/lib/format";
import { explorePools, ExploreParams, getDexesWithPools, getRunInfo, PAGE_SIZE } from "@/lib/queries";

export const metadata: Metadata = { title: "Explore Pools" };
export const dynamic = "force-dynamic";

const field = "rounded-md border border-line bg-surface-2 px-2.5 py-1.5 text-sm text-ink placeholder:text-muted focus:border-line-strong focus:outline-none";

export default async function ExplorePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const flat = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]).filter(([, v]) => v !== "" && v !== undefined));
  const p = ExploreParams.parse(flat);
  const [{ rows, total }, dexes, run] = await Promise.all([explorePools(p), getDexesWithPools(), getRunInfo()]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const href = (patch: Record<string, string | number | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...flat, ...patch })) if (v !== undefined && v !== "") q.set(k, String(v));
    const s = q.toString();
    return s ? `/pools?${s}` : "/pools";
  };
  const sortHref = (key: string) => href({ sort: key, dir: p.sort === key && p.dir === "desc" ? "asc" : "desc", page: undefined });

  return (
    <div className="fade-in">
      <PageHeader
        title="Explore Pools"
        lede="Every pool PoolScope tracks, with the latest verifiable liquidity and how it has moved. Click a column to sort; click a pool for its history and health analysis."
        aside={<UpdatedNote at={run.finishedAt} status={run.status} />}
      />

      <form method="get" action="/pools" className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <label className="col-span-2 flex flex-col gap-1 text-xs text-muted sm:col-span-3 lg:col-span-2">
          Search
          <input name="q" defaultValue={p.q ?? ""} placeholder="Name, pool or token address" className={field} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          DEX
          <select name="dex" defaultValue={p.dex ?? ""} className={field}>
            <option value="">All</option>
            {dexes.map((d) => (
              <option key={d.dex} value={d.dex}>
                {dexName(d.dex)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Min liquidity (USD)
          <input name="minLiq" type="number" min={0} step="any" defaultValue={p.minLiq ?? ""} placeholder="0" className={`${field} num`} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Min 24h volume (USD)
          <input name="minVol" type="number" min={0} step="any" defaultValue={p.minVol ?? ""} placeholder="0" className={`${field} num`} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Max age
          <select name="maxAgeH" defaultValue={p.maxAgeH?.toString() ?? ""} className={field}>
            <option value="">Any</option>
            <option value="6">6 hours</option>
            <option value="24">24 hours</option>
            <option value="72">3 days</option>
            <option value="168">7 days</option>
            <option value="720">30 days</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          State
          <select name="state" defaultValue={p.state ?? ""} className={field}>
            <option value="">Any</option>
            {["ACTIVE", "DORMANT", "DRAINED", "MIGRATED", "UNAVAILABLE", "UNKNOWN"].map((s) => (
              <option key={s} value={s}>
                {s[0] + s.slice(1).toLowerCase()}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Universe
          <select name="universe" defaultValue={p.universe ?? ""} className={field}>
            <option value="">All</option>
            <option value="amm">New AMM pools</option>
            <option value="migrated">Migrated from curves</option>
            <option value="curve_sample">Launchpad curve sample</option>
          </select>
        </label>
        <input type="hidden" name="sort" value={p.sort} />
        <input type="hidden" name="dir" value={p.dir} />
        <div className="col-span-2 flex items-end gap-2 sm:col-span-1">
          <button type="submit" className="rounded-md bg-ink px-3 py-1.5 text-sm font-medium text-page hover:bg-ink-2">
            Apply
          </button>
          <Link href="/pools" className="px-2 py-1.5 text-sm text-muted hover:text-ink">
            Reset
          </Link>
        </div>
      </form>

      <Panel>
        <p className="mb-3 text-xs text-muted">
          {fmtNum(total)} pools · page {p.page} of {pages}
        </p>
        {rows.length ? (
          <PoolTable rows={rows} columns={["liquidity", "volume", "change24h", "retention", "decay", "vlr", "age", "state"]} sortHref={sortHref} sort={p.sort} dir={p.dir} />
        ) : (
          <Empty>No pools match these filters.</Empty>
        )}
        {pages > 1 && (
          <nav aria-label="Pagination" className="mt-4 flex items-center justify-between text-sm">
            {p.page > 1 ? (
              <Link href={href({ page: p.page - 1 })} className="text-ink-2 hover:text-ink">
                ← Previous
              </Link>
            ) : (
              <span />
            )}
            {p.page < pages ? (
              <Link href={href({ page: p.page + 1 })} className="text-ink-2 hover:text-ink">
                Next →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </Panel>
    </div>
  );
}
