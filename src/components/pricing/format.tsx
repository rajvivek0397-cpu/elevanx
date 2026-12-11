import { cn } from "@/lib/cn";
import type { BadgeTone } from "@/components/ui/badge";
import type { Position } from "@/lib/domain/pricing";

export const POSITION_TONE: Record<Position, BadgeTone> = {
  cheapest: "blue",
  below_median: "green",
  at_median: "neutral",
  above_median: "amber",
  most_expensive: "red",
};

const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });

/** ₹1,299 or ₹12.5: no trailing zeros. */
export const rs = (n: number | null | undefined) => (n === null || n === undefined ? "—" : rupees.format(n));

export function MarginValue({ pct, target, className }: { pct: number | null | undefined; target: number; className?: string }) {
  if (pct === null || pct === undefined) return <span className={cn("text-muted", className)}>—</span>;
  const tone = pct < 0 ? "text-red-700" : pct < target ? "text-amber-700" : "text-emerald-700";
  return <span className={cn("font-semibold tabular-nums", tone, className)}>{pct.toFixed(1)}%</span>;
}
