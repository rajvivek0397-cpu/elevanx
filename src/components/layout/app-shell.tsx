"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Bot, Boxes, ClipboardCheck, Gauge, Image as ImageIcon, Building2, FileSearch, FileText, IndianRupee, LayoutDashboard, LogOut, Megaphone, Menu, Package, PackageX, PenLine, ScanSearch, Telescope, TrendingUp, Handshake, Upload, X } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { signOut } from "@/lib/actions/auth";
import { cn } from "@/lib/cn";

export type NavSection = { section: string; items: { href: string; label: string; icon: LucideIcon; exact?: boolean }[] };

const NAV: NavSection[] = [
  {
    section: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/clients", label: "Command centre", icon: Gauge },
    ],
  },
  {
    section: "Grow",
    items: [
      { href: "/brands", label: "Brands", icon: Building2 },
      { href: "/client-onboarding", label: "Client onboarding", icon: ClipboardCheck },
      { href: "/uploads", label: "Data uploads", icon: Upload },
      { href: "/products", label: "Product catalogue", icon: Package },
      { href: "/audits", label: "Brand audits", icon: ScanSearch },
      { href: "/reports", label: "Client reports", icon: FileText },
      { href: "/sales", label: "Sales pipeline", icon: Handshake },
    ],
  },
  {
    section: "Intelligence",
    items: [
      { href: "/intelligence", label: "Product intelligence", icon: FileSearch },
      { href: "/research", label: "Market research", icon: Telescope },
      { href: "/listings", label: "Listings & content", icon: PenLine },
      { href: "/creatives", label: "Creative intelligence", icon: ImageIcon },
      { href: "/pricing", label: "Pricing & market", icon: IndianRupee },
      { href: "/inventory", label: "Inventory & warehouse", icon: Boxes },
      { href: "/ads", label: "Ads & performance", icon: Megaphone },
      { href: "/performance", label: "Marketplace performance", icon: TrendingUp },
      { href: "/returns", label: "Returns & RTO", icon: PackageX },
      { href: "/agents", label: "AI agents", icon: Bot },
    ],
  },
];

type ShellProps = {
  organizationName: string;
  email: string | null;
  role: string;
  children: ReactNode;
};

function NavLinks({ nav, onNavigate }: { nav: NavSection[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="space-y-6" aria-label="Main">
      {nav.map(({ section, items }) => (
        <div key={section}>
          <p className="eyebrow px-3 pb-2 text-[0.65rem] text-slate-500">{section}</p>
          <div className="space-y-1">
            {items.map(({ href, label, icon: Icon, exact }) => {
              const active = pathname === href || (!exact && pathname.startsWith(`${href}/`));
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-all",
                    active ? "bg-white text-navy-900 shadow-lg shadow-black/20" : "text-slate-300 hover:bg-white/[0.06] hover:text-white",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-7 items-center justify-center rounded-lg transition-colors",
                      active ? "bg-gradient-to-br from-brand-400 to-brand-600 text-white" : "bg-white/[0.06] text-slate-300 group-hover:text-brand-300",
                    )}
                  >
                    <Icon className="size-4" aria-hidden />
                  </span>
                  {label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

function SidebarFooter({ organizationName, email, role }: Omit<ShellProps, "children">) {
  return (
    <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
      <div className="flex items-center gap-3 px-1">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-400 to-brand-600 text-sm font-bold text-white" aria-hidden>
          {organizationName.trim().charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">{organizationName}</p>
          <p className="truncate text-xs text-slate-400">
            {email ?? "Signed in"} · <span className="capitalize">{role.replace(/_/g, " ")}</span>
          </p>
        </div>
      </div>
      <form action={signOut}>
        <button
          type="submit"
          className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-sm font-semibold text-slate-300 hover:bg-white/5 hover:text-white"
        >
          <LogOut className="size-4" aria-hidden />
          Sign out
        </button>
      </form>
    </div>
  );
}

export function AppShell(props: ShellProps) {
  return <Shell nav={NAV} {...props} />;
}

/** The sidebar layout, shared by the agency app and the client portal. */
export function Shell({ children, nav, ...user }: ShellProps & { nav: NavSection[] }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="min-h-screen lg:pl-72 print:pl-0">
      {/* Desktop sidebar */}
      <aside className="surface-sidebar fixed inset-y-0 left-0 hidden w-72 flex-col px-4 py-6 lg:flex print:hidden">
        <div className="px-3 pb-8">
          <Logo inverted />
        </div>
        <div className="flex-1 overflow-y-auto">
          <NavLinks nav={nav} />
        </div>
        <SidebarFooter {...user} />
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 print:hidden items-center justify-between border-b border-line bg-white/90 px-4 backdrop-blur lg:hidden">
        <Logo />
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-lg p-2 text-navy-800 hover:bg-canvas"
          aria-label="Open menu"
          aria-expanded={open}
        >
          <Menu className="size-5" />
        </button>
      </header>

      {/* Mobile drawer */}
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" className="absolute inset-0 bg-navy-950/60 backdrop-blur-sm" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div className="surface-sidebar absolute inset-y-0 left-0 flex w-72 flex-col px-4 py-6">
            <div className="flex items-center justify-between px-3 pb-6">
              <Logo inverted />
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-slate-300 hover:text-white" aria-label="Close menu">
                <X className="size-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <NavLinks nav={nav} onNavigate={() => setOpen(false)} />
            </div>
            <SidebarFooter {...user} />
          </div>
        </div>
      ) : null}

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}
