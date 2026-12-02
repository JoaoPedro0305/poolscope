/** Formatação de exibição. Valores ausentes viram "–", nunca zero. */

export const DASH = "–";

export function fmtUsd(v: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  const compact = opts.compact ?? true;
  if (compact && Math.abs(v) >= 1000) {
    return "$" + new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);
  }
  return "$" + new Intl.NumberFormat("en-US", { maximumFractionDigits: v < 10 ? 2 : 0 }).format(v);
}

export function fmtNum(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(v);
}

export function fmtCompact(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);
}

export function fmtPct(v: number | null | undefined, opts: { signed?: boolean; digits?: number } = {}): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  const d = opts.digits ?? 1;
  const s = Math.abs(v) >= 1000 ? fmtCompact(v) : v.toFixed(d);
  return (opts.signed && v > 0 ? "+" : "") + s + "%";
}

export function fmtRatio(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  return (v >= 100 ? fmtCompact(v) : v.toFixed(v >= 10 ? 1 : 2)) + "×";
}

export function fmtAge(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return DASH;
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 48) return `${Math.round(hours)}h`;
  return `${Math.round(hours / 24)}d`;
}

export function fmtAgo(date: Date | string | null | undefined, now = new Date()): string {
  if (!date) return DASH;
  const d = typeof date === "string" ? new Date(date) : date;
  const min = (now.getTime() - d.getTime()) / 60_000;
  if (min < 1) return "just now";
  if (min < 60) return `${Math.round(min)} min ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} d ago`;
}

export function fmtDateTime(date: Date | string | null | undefined): string {
  if (!date) return DASH;
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

export function shortAddr(a: string | null | undefined): string {
  if (!a) return DASH;
  return a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a;
}

const DEX_NAMES: Record<string, string> = {
  pumpswap: "PumpSwap",
  "pump-fun": "Pump.fun",
  raydium: "Raydium AMM",
  "raydium-clmm": "Raydium CLMM",
  "raydium-launchlab": "Raydium LaunchLab",
  orca: "Orca",
  meteora: "Meteora DLMM",
  "meteora-damm-v2": "Meteora DAMM v2",
  "meteora-dlmm-pro": "Meteora DLMM Pro",
  "meteora-dbc": "Meteora DBC",
  "letsbonk-fun": "LetsBonk",
  fluxbeam: "FluxBeam",
  "saros-amm": "Saros AMM",
  "saros-dlmm": "Saros DLMM",
  byreal: "Byreal",
  "pancakeswap-v3-solana": "PancakeSwap v3",
  defituna: "DefiTuna",
  dexlab: "Dexlab",
  deepswap: "DeepSwap",
};

export function dexName(id: string | null | undefined): string {
  if (!id) return DASH;
  return DEX_NAMES[id] ?? id;
}
