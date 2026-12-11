import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { formatNumber } from "@/lib/domain/format";

export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  href,
}: {
  label: string;
  value: number | string;
  icon: LucideIcon;
  hint?: string;
  href?: string;
}) {
  const body = (
    <div className="relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-line/80 bg-surface p-5 shadow-card transition-all duration-200 group-hover:-translate-y-0.5 group-hover:border-brand-200 group-hover:shadow-lift sm:p-6">
      <div aria-hidden className="absolute -right-10 -top-10 size-28 rounded-full bg-brand-50 transition-colors group-hover:bg-brand-100" />
      <div className="relative flex items-start justify-between gap-3">
        <div className="flex size-10 items-center justify-center rounded-xl bg-navy-900 text-brand-400">
          <Icon className="size-5" aria-hidden />
        </div>
        {href ? <ArrowUpRight className="size-5 text-navy-500 transition-colors group-hover:text-brand-600" aria-hidden /> : null}
      </div>
      <div className="relative mt-6">
        <p className="font-display text-3xl font-extrabold tracking-tight text-navy-900 tabular-nums sm:text-4xl">{typeof value === "number" ? formatNumber(value) : value}</p>
        <p className="mt-1 text-sm font-semibold text-navy-800">{label}</p>
        {hint ? <p className="mt-0.5 text-xs text-muted">{hint}</p> : null}
      </div>
    </div>
  );
  return href ? (
    <Link href={href} className="group block focus-visible:rounded-2xl">
      {body}
    </Link>
  ) : (
    body
  );
}
