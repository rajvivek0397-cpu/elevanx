import { cn } from "@/lib/cn";

export function Logo({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)}>
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
        <rect width="32" height="32" rx="8" className={inverted ? "fill-white" : "fill-navy-900"} />
        <path d="M9 22 L16 10 L23 22" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="stroke-brand-500" />
        <path d="M12.5 17.5 H19.5" strokeWidth="2.5" strokeLinecap="round" className={inverted ? "stroke-navy-900" : "stroke-white"} />
      </svg>
      <span className={cn("text-lg", inverted ? "text-white" : "text-navy-900")}>
        Elevan<span className="text-brand-500">X</span>
      </span>
    </span>
  );
}
