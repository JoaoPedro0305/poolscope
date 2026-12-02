"use client";

import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export const COMPARE_COLORS = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181"];

export function CompareChart({ series }: { series: { label: string; points: { t: number; v: number }[] }[] }) {
  const fmtT = (t: number) => new Date(t).toISOString().slice(5, 16).replace("T", " ");
  return (
    <div style={{ height: 300 }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
          <CartesianGrid stroke="var(--grid)" vertical={false} />
          <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} stroke="var(--axis)" tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} tickFormatter={fmtT} minTickGap={48} allowDuplicatedCategory={false} />
          <YAxis stroke="var(--axis)" axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} width={48} />
          <Tooltip
            cursor={{ stroke: "var(--axis)" }}
            contentStyle={{ background: "var(--surface-2)", border: "1px solid var(--border-strong)", borderRadius: 6, fontSize: 12 }}
            labelStyle={{ color: "var(--muted)" }}
            itemStyle={{ color: "var(--text)" }}
            labelFormatter={(t) => `${fmtT(Number(t))} UTC`}
            formatter={(v, name) => [Number(v).toFixed(1), String(name)]}
          />
          <Legend iconType="plainline" wrapperStyle={{ fontSize: 11, paddingTop: 6 }} formatter={(v) => <span style={{ color: "var(--text-2)" }}>{v}</span>} />
          {series.map((s, i) => (
            <Line isAnimationActive={false} key={s.label} data={s.points} dataKey="v" name={s.label} type="monotone" stroke={COMPARE_COLORS[i]} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
