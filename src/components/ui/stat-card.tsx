import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { formatNumber } from "@/lib/domain/format";

export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  href,
}: {
  label: string;
  value: number;
  icon: LucideIcon;
  hint?: string;
  href?: string;
}) {
  const body = (
    <div className="flex h-full items-start justify-between gap-3 rounded-xl border border-line bg-surface p-4 sm:p-5 shadow-[0_1px_2px_rgba(11,27,63,0.04)] transition-colors group-hover:border-brand-200">
      <div className="min-w-0">
        <p className="text-sm font-medium text-muted">{label}</p>
        <p className="mt-2 text-2xl font-semibold sm:text-3xl tracking-tight text-navy-900 tabular-nums">{formatNumber(value)}</p>
        {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
      </div>
      <div className="hidden size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 sm:flex">
        <Icon className="size-5" aria-hidden />
      </div>
    </div>
  );
  return href ? (
    <Link href={href} className="group block focus-visible:rounded-xl">
      {body}
    </Link>
  ) : (
    body
  );
}
