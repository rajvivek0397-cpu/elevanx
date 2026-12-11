import type { ReactNode } from "react";

/**
 * Page hero: a deep navy band with an orange glow, a small eyebrow label,
 * a large title and an optional row of live figures underneath.
 */
export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: string;
  /** Optional content under the title, such as <HeroStats>. */
  children?: ReactNode;
}) {
  return (
    <div data-tone="dark" className="group/hero surface-hero relative mb-8 overflow-hidden rounded-3xl px-6 py-8 text-white shadow-lift sm:px-10 sm:py-10">
      <div aria-hidden className="grid-texture pointer-events-none absolute inset-0" />
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-brand-500/25 blur-3xl" />
      <div className="relative flex flex-wrap items-end justify-between gap-6">
        <div className="min-w-0 max-w-3xl">
          {eyebrow ? (
            <p className="eyebrow mb-3 inline-flex items-center gap-2 text-brand-300">
              <span className="size-1.5 rounded-full bg-brand-400" aria-hidden />
              {eyebrow}
            </p>
          ) : null}
          <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">{title}</h1>
          {description ? <p className="mt-3 max-w-2xl text-base text-slate-300">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children ? <div className="relative mt-8">{children}</div> : null}
    </div>
  );
}

/** Large figures inside a PageHeader. Pass only real values. */
export function HeroStats({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="bg-navy-950/60 px-5 py-4 backdrop-blur">
          <dt className="text-xs font-medium uppercase tracking-wider text-slate-400">{item.label}</dt>
          <dd className="mt-1 font-display text-3xl font-extrabold tabular-nums tracking-tight">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
