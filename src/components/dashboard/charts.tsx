"use client";

import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const AXIS = { fontSize: 12, fill: "#5b6785" };
const GRID = "#e5e8f0";

function ChartTooltip({ active, payload, label, unit }: { active?: boolean; payload?: { value: number }[]; label?: string; unit: string }) {
  if (!active || !payload?.length) return null;
  const v = payload[0].value;
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-medium text-navy-900">{label}</p>
      <p className="mt-0.5 text-muted">
        {v} {v === 1 ? unit : `${unit}s`}
      </p>
    </div>
  );
}

/** Brands by onboarding status: one series, horizontal bars. */
export function StatusChart({ data }: { data: { label: string; count: number }[] }) {
  return (
    <div className="h-56 w-full" role="img" aria-label={`Brands by onboarding status: ${data.map((d) => `${d.label} ${d.count}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 8 }} barCategoryGap={10}>
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="label" width={92} tick={AXIS} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: "rgba(11,27,63,0.04)" }} content={<ChartTooltip unit="brand" />} />
          <Bar dataKey="count" fill="#f76b15" radius={[0, 4, 4, 0]} maxBarSize={22}>
            <LabelList dataKey="count" position="right" fontSize={12} fill="#0b1b3f" />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Brands added per month, last six months: one series, columns. */
export function MonthlyBrandsChart({ data }: { data: { label: string; brands: number }[] }) {
  return (
    <div className="h-56 w-full" role="img" aria-label={`Brands added per month: ${data.map((d) => `${d.label} ${d.brands}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 16, right: 8, bottom: 0, left: -16 }} barCategoryGap="30%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: "rgba(11,27,63,0.04)" }} content={<ChartTooltip unit="brand" />} />
          <Bar dataKey="brands" fill="#142a5c" radius={[4, 4, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
