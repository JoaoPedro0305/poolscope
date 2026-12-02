import type { ReactNode } from "react";
import { fmtAgo, fmtDateTime } from "@/lib/format";

export function PageHeader({ title, lede, aside }: { title: string; lede?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-col gap-4 border-b border-line pb-6 md:flex-row md:items-end md:justify-between">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {lede && <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{lede}</p>}
      </div>
      {aside}
    </header>
  );
}

export function UpdatedNote({ at, status }: { at: Date | null; status?: string | null }) {
  return (
    <p className="text-xs text-muted" title={at ? fmtDateTime(at) : undefined}>
      Last collection {fmtAgo(at)}
      {status && status !== "ok" ? ` (${status})` : ""} · refreshed every 10 min
    </p>
  );
}

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="num mt-1 truncate text-[22px] leading-tight text-ink">{value}</dd>
      {note && <dd className="mt-1 text-xs leading-snug text-muted">{note}</dd>}
    </div>
  );
}

export function Panel({
  title,
  subtitle,
  children,
  className = "",
  action,
}: {
  title?: string;
  subtitle?: ReactNode;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <section className={`min-w-0 rounded-lg border border-line bg-surface ${className}`}>
      {(title || action) && (
        <div className="flex items-start justify-between gap-4 px-4 pt-4 sm:px-5">
          <div>
            {title && <h2 className="text-sm font-medium text-ink">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs leading-relaxed text-muted">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      <div className="px-4 pt-3 pb-4 sm:px-5">{children}</div>
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-md border border-dashed border-line-strong px-4 py-8 text-center text-sm text-muted">{children}</div>;
}

export const STATE_META: Record<string, { label: string; color: string; glyph: string; help: string }> = {
  ACTIVE: { label: "Active", color: "var(--st-active)", glyph: "●", help: "Liquidity present and at least one trade in 24 h" },
  DORMANT: { label: "Dormant", color: "var(--st-dormant)", glyph: "◐", help: "Liquidity present, no trades in 24 h" },
  DRAINED: { label: "Drained", color: "var(--st-drained)", glyph: "▼", help: "Quote side under $250 or under 5% of its initial balance" },
  MIGRATED: { label: "Migrated", color: "var(--st-migrated)", glyph: "→", help: "Launchpad curve completed; liquidity moved to another pool" },
  UNAVAILABLE: { label: "Unavailable", color: "var(--st-unavailable)", glyph: "✕", help: "Missing from 3 batch reads and confirmed 404" },
  UNKNOWN: { label: "Unknown", color: "var(--st-unknown)", glyph: "?", help: "No observation close enough to the horizon" },
  NOT_REACHED: { label: "Not reached", color: "transparent", glyph: "…", help: "Horizon is still in the future" },
};

export const STATE_ORDER = ["ACTIVE", "DORMANT", "DRAINED", "UNAVAILABLE", "MIGRATED", "UNKNOWN"] as const;

export function StateBadge({ state }: { state: string | null }) {
  const m = STATE_META[state ?? "UNKNOWN"] ?? STATE_META.UNKNOWN;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-ink-2" title={m.help}>
      <span aria-hidden="true" style={{ color: state === "UNKNOWN" ? "var(--muted)" : m.color }}>
        {m.glyph}
      </span>
      {m.label}
    </span>
  );
}

export function Delta({ value, digits = 1, suffix = "%" }: { value: number | null; digits?: number; suffix?: string }) {
  if (value === null || !Number.isFinite(value)) return <span className="text-muted">–</span>;
  const cls = value > 0 ? "text-up" : value < 0 ? "text-down" : "text-ink-2";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  const abs = Math.abs(value);
  const s = abs >= 1000 ? new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(abs) : abs.toFixed(digits);
  return (
    <span className={`num ${cls}`}>
      {sign}
      {s}
      {suffix}
    </span>
  );
}

export function SourceLine({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-[11px] leading-relaxed text-muted">{children}</p>;
}
