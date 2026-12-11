"use client";

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const AXIS = { fontSize: 12, fill: "#5b6785" };
const GRID = "#e5e8f0";
const short = (n: number) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `₹${Math.round(n / 1e3)}k` : `₹${n}`);

type Point = { label: string; revenue: number; units: number; partial: boolean };

function TrendTooltip({ active, payload }: { active?: boolean; payload?: { payload: Point }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-medium text-navy-900">
        {p.label}
        {p.partial ? " (part week)" : ""}
      </p>
      <p className="mt-0.5 text-muted">
        ₹{Math.round(p.revenue).toLocaleString("en-IN")} · {p.units.toLocaleString("en-IN")} units
      </p>
    </div>
  );
}

/** Sales per week (or per report period), one marketplace. */
export function SalesTrendChart({ data, title }: { data: Point[]; title: string }) {
  return (
    <div className="h-56 w-full" role="img" aria-label={`${title}: ${data.map((d) => `${d.label} ₹${Math.round(d.revenue)}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: 8 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis tick={AXIS} axisLine={false} tickLine={false} tickFormatter={short} width={56} />
          <Tooltip cursor={{ fill: "rgba(11,27,63,0.04)" }} content={<TrendTooltip />} />
          <Bar dataKey="revenue" fill="#f76b15" radius={[4, 4, 0, 0]} maxBarSize={36}>
            {data.map((d) => (
              // Part weeks (the first and last of a file) are lighter, so a short week doesn't read as a fall.
              <Cell key={d.label} fill="#f76b15" fillOpacity={d.partial ? 0.4 : 1} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
