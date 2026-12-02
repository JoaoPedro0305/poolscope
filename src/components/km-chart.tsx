"use client";

import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { KmChartPoint } from "@/lib/km-points";

export type { KmChartPoint };

export interface KmSeries {
  label: string;
  color: string;
  points: KmChartPoint[];
}

const fmtH = (h: number) => (h < 1 ? `${Math.round(h * 60)}m` : `${h % 1 === 0 ? h : h.toFixed(1)}h`);

/** Uma ou mais curvas de Kaplan–Meier num eixo só, com faixa de 95% por série. */
export function KmChart({ series, maxHours, height = 260 }: { series: KmSeries[]; maxHours: number; height?: number }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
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
            allowDuplicatedCategory={false}
          />
          <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} stroke="var(--axis)" axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} tickFormatter={(v) => `${v}%`} width={44} />
          <Tooltip
            cursor={{ stroke: "var(--axis)" }}
            contentStyle={{ background: "var(--surface-2)", border: "1px solid var(--border-strong)", borderRadius: 6, fontSize: 12 }}
            labelStyle={{ color: "var(--muted)" }}
            itemStyle={{ color: "var(--text)" }}
            labelFormatter={(h) => `${fmtH(Number(h))} after creation`}
            formatter={(v, name) => (Array.isArray(v) ? [null, null] : [`${Number(v).toFixed(1)}% not yet pulled`, String(name)])}
          />
          {series.length > 1 && (
            <Legend
              iconType="plainline"
              wrapperStyle={{ fontSize: 11, paddingTop: 6 }}
              formatter={(v) => <span style={{ color: "var(--text-2)" }}>{v}</span>}
            />
          )}
          {series.map((s) => (
            <Area
              key={`band-${s.label}`}
              data={s.points}
              type="stepAfter"
              dataKey="band"
              stroke="none"
              fill={s.color}
              fillOpacity={0.15}
              isAnimationActive={false}
              legendType="none"
              tooltipType="none"
            />
          ))}
          {series.map((s) => (
            <Line
              key={s.label}
              data={s.points}
              name={s.label}
              type="stepAfter"
              dataKey="s"
              stroke={s.color}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
