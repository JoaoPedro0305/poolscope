"use client";

import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps, type TooltipValueType } from "recharts";

export interface KmChartPoint {
  /** horas desde a criação */
  h: number;
  /** % ainda sem retirada */
  s: number;
  band: [number, number];
  atRisk: number;
}

const fmtH = (h: number) => (h < 1 ? `${Math.round(h * 60)}m` : `${h % 1 === 0 ? h : h.toFixed(1)}h`);

export function KmChart({ data, maxHours }: { data: KmChartPoint[]; maxHours: number }) {
  return (
    <div style={{ height: 260 }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
          <CartesianGrid stroke="var(--grid)" vertical={false} />
          <XAxis
            dataKey="h"
            type="number"
            domain={[0, maxHours]}
            ticks={[0, 1, 3, 6, 12, 24, 48].filter((t) => t <= maxHours)}
            stroke="var(--axis)"
            tick={{ fill: "var(--muted)", fontSize: 11 }}
            tickLine={false}
            tickFormatter={fmtH}
          />
          <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} stroke="var(--axis)" axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} tickFormatter={(v) => `${v}%`} width={44} />
          <Tooltip
            cursor={{ stroke: "var(--axis)" }}
            content={(p: TooltipContentProps<TooltipValueType, string | number>) => {
              const d = p.active ? (p.payload?.[0]?.payload as KmChartPoint | undefined) : undefined;
              return d ? (
                <div className="rounded-md border border-line-strong bg-surface-2 px-3 py-2 text-xs shadow-lg shadow-black/40">
                  <div className="text-muted">{fmtH(d.h)} after creation</div>
                  <div className="num mt-0.5 text-ink">{d.s.toFixed(1)}% not yet pulled</div>
                  <div className="num text-ink-2">
                    95% CI {d.band[0].toFixed(1)}–{d.band[1].toFixed(1)}%
                  </div>
                  <div className="num text-muted">{d.atRisk} pools under observation</div>
                </div>
              ) : null;
            }}
          />
          <Area type="stepAfter" dataKey="band" stroke="none" fill="var(--series-2)" fillOpacity={0.15} isAnimationActive={false} />
          <Line type="stepAfter" dataKey="s" stroke="var(--series-2)" strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
