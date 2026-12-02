"use client";

/**
 * Gráficos (Recharts). Regras do método de dataviz: marcas finas, um eixo só,
 * grade recessiva, tooltip em todo gráfico, legenda quando há ≥ 2 séries,
 * texto sempre em tinta de texto (nunca na cor da série).
 */
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
  type TooltipContentProps,
  type TooltipValueType,
} from "recharts";
import { fmtCompact, fmtNum, fmtUsd } from "@/lib/format";

type TP = TooltipContentProps<TooltipValueType, string | number>;

/**
 * Formatos por nome: componentes de servidor não podem passar funções para
 * componentes de cliente, então a escolha do formato viaja como string.
 */
export type ValueFormat = "usd" | "amount" | "price";
export type TimeFormat = "hour";

const VALUE_FORMATS: Record<ValueFormat, (v: number) => string> = {
  usd: (v) => fmtUsd(v),
  amount: (v) => fmtNum(v, Math.abs(v) < 100 ? 2 : 0),
  price: (v) => (v !== 0 && Math.abs(v) < 0.01 ? v.toExponential(2) : `$${v.toFixed(4)}`),
};
const TIME_FORMATS: Record<TimeFormat, (v: string) => string> = {
  hour: (v) => v.slice(5, 13).replace("T", " ") + "h",
};

const AXIS = { stroke: "var(--axis)", tick: { fill: "var(--muted)", fontSize: 11 }, tickLine: false } as const;
const GRID = { stroke: "var(--grid)", strokeDasharray: "0", vertical: false } as const;

function Box({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-line-strong bg-surface-2 px-3 py-2 text-xs shadow-lg shadow-black/40">{children}</div>
  );
}

type Row = Record<string, string | number | null>;

export function BucketBars({
  data,
  x,
  y,
  yLabel,
  height = 200,
  color = "var(--series-1)",
}: {
  data: Row[];
  x: string;
  y: string;
  yLabel: string;
  height?: number;
  color?: string;
}) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: -16, bottom: 0 }} barCategoryGap={2}>
          <CartesianGrid {...GRID} />
          <XAxis dataKey={x} {...AXIS} interval={0} />
          <YAxis {...AXIS} axisLine={false} allowDecimals={false} width={44} />
          <Tooltip
            cursor={{ fill: "rgba(255,255,255,0.04)" }}
            content={(p: TP) =>
              p.active && p.payload?.length ? (
                <Box>
                  <div className="text-muted">{String(p.label)}</div>
                  <div className="num mt-0.5 text-ink">
                    {fmtCompact(Number(p.payload[0].value))} {yLabel}
                  </div>
                </Box>
              ) : null
            }
          />
          <Bar dataKey={y} fill={color} radius={[4, 4, 0, 0]} maxBarSize={56} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface StackSeries {
  key: string;
  label: string;
  color: string;
}

export function StackedBars({ data, x, series, height = 220, xFormat: xFormatName }: { data: Row[]; x: string; series: StackSeries[]; height?: number; xFormat?: TimeFormat }) {
  const xFormat = xFormatName ? TIME_FORMATS[xFormatName] : undefined;
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: -16, bottom: 0 }} barCategoryGap={2}>
          <CartesianGrid {...GRID} />
          <XAxis dataKey={x} {...AXIS} tickFormatter={xFormat} minTickGap={24} />
          <YAxis {...AXIS} axisLine={false} allowDecimals={false} width={44} />
          <Tooltip
            cursor={{ fill: "rgba(255,255,255,0.04)" }}
            content={(p: TP) =>
              p.active && p.payload?.length ? (
                <Box>
                  <div className="mb-1 text-muted">{xFormat ? xFormat(String(p.label)) : String(p.label)}</div>
                  {[...p.payload].reverse().map((e) => (
                    <div key={String(e.dataKey)} className="flex items-center justify-between gap-4">
                      <span className="flex items-center gap-1.5 text-ink-2">
                        <span className="inline-block size-2 rounded-sm" style={{ background: e.color }} />
                        {series.find((s) => s.key === e.dataKey)?.label}
                      </span>
                      <span className="num text-ink">{fmtCompact(Number(e.value))}</span>
                    </div>
                  ))}
                </Box>
              ) : null
            }
          />
          <Legend
            iconType="square"
            iconSize={8}
            wrapperStyle={{ fontSize: 11, color: "var(--text-2)", paddingTop: 6 }}
            formatter={(v) => <span style={{ color: "var(--text-2)" }}>{series.find((s) => s.key === v)?.label ?? v}</span>}
          />
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              isAnimationActive={false}
              stackId="a"
              fill={s.color}
              stroke="var(--surface)"
              strokeWidth={1}
              radius={i === series.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
              maxBarSize={28}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LiqVolScatter({ data, height = 280 }: { data: { address: string; name: string | null; liquidity: number; volume: number }[]; height?: number }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 8, right: 8, left: -8, bottom: 4 }}>
          <CartesianGrid stroke="var(--grid)" />
          <XAxis
            type="number"
            dataKey="liquidity"
            scale="log"
            domain={["auto", "auto"]}
            {...AXIS}
            tickFormatter={(v) => fmtUsd(v)}
            name="Verifiable liquidity"
          />
          <YAxis type="number" dataKey="volume" scale="log" domain={["auto", "auto"]} {...AXIS} axisLine={false} tickFormatter={(v) => fmtUsd(v)} width={56} />
          <ZAxis range={[28, 28]} />
          <Tooltip
            cursor={{ stroke: "var(--axis)" }}
            content={(p: TP) => {
              const d = p.active ? (p.payload?.[0]?.payload as { name: string | null; liquidity: number; volume: number } | undefined) : undefined;
              return d ? (
                <Box>
                  <div className="text-ink">{d.name ?? "Pool"}</div>
                  <div className="num mt-0.5 text-ink-2">Liquidity {fmtUsd(d.liquidity)}</div>
                  <div className="num text-ink-2">24h volume {fmtUsd(d.volume)}</div>
                  <div className="num text-ink-2">Ratio {(d.volume / d.liquidity).toFixed(2)}×</div>
                </Box>
              ) : null;
            }}
          />
          <Scatter isAnimationActive={false} data={data} fill="var(--series-1)" fillOpacity={0.7} stroke="var(--surface)" strokeWidth={1} />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TimeArea({
  data,
  y,
  yLabel,
  format,
  height = 220,
  color = "var(--series-1)",
}: {
  data: { t: number; [k: string]: number | null }[];
  y: string;
  yLabel: string;
  format: ValueFormat;
  height?: number;
  color?: string;
}) {
  const fmtV = VALUE_FORMATS[format];
  const fmtT = (t: number) => new Date(t).toISOString().slice(5, 16).replace("T", " ");
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
          <CartesianGrid {...GRID} />
          <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} scale="time" {...AXIS} tickFormatter={fmtT} minTickGap={48} />
          <YAxis {...AXIS} axisLine={false} tickFormatter={(v) => fmtV(Number(v))} width={64} />
          <Tooltip
            cursor={{ stroke: "var(--axis)" }}
            content={(p: TP) =>
              p.active && p.payload?.length ? (
                <Box>
                  <div className="text-muted">{fmtT(Number(p.label))} UTC</div>
                  <div className="num mt-0.5 text-ink">
                    {p.payload[0].value === null ? "–" : fmtV(Number(p.payload[0].value))} <span className="text-muted">{yLabel}</span>
                  </div>
                </Box>
              ) : null
            }
          />
          <Area isAnimationActive={false} type="monotone" dataKey={y} stroke={color} strokeWidth={2} fill={color} fillOpacity={0.12} connectNulls={false} dot={false} activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
