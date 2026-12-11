import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "destructive";
type Size = "sm" | "md" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap";
const variants: Record<Variant, string> = {
  primary:
    "bg-gradient-to-b from-brand-400 to-brand-500 text-white shadow-glow hover:from-brand-500 hover:to-brand-600 active:translate-y-px",
  // On dark hero bands (group/hero with data-tone=dark) the secondary button turns translucent.
  secondary:
    "border border-line bg-white text-navy-900 shadow-sm hover:border-navy-900/20 hover:bg-canvas group-data-[tone=dark]/hero:border-white/20 group-data-[tone=dark]/hero:bg-white/10 group-data-[tone=dark]/hero:text-white group-data-[tone=dark]/hero:shadow-none group-data-[tone=dark]/hero:hover:bg-white/20",
  ghost: "text-navy-700 hover:bg-navy-900/5 group-data-[tone=dark]/hero:text-slate-200 group-data-[tone=dark]/hero:hover:bg-white/10",
  danger: "border border-red-200 bg-white text-red-700 hover:bg-red-50",
  destructive: "bg-red-600 text-white shadow-sm hover:bg-red-700 active:translate-y-px",
};
const sizes: Record<Size, string> = {
  sm: "h-8 px-3.5 text-sm",
  md: "h-10 px-5 text-sm",
  lg: "h-12 px-6 text-base",
};

export function buttonClass(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button className={buttonClass(variant, size, className)} {...props} />;
}

export function ButtonLink({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />;
}
