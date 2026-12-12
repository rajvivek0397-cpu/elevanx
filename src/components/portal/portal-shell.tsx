"use client";

import type { ReactNode } from "react";
import { BarChart3, Boxes, CheckCircle2, FolderUp, LayoutDashboard, MessageSquarePlus, Package, Sparkles, Undo2 } from "lucide-react";
import { Shell, type NavSection } from "@/components/layout/app-shell";

export function PortalShell({
  brandId,
  brandName,
  agencyName,
  email,
  role,
  children,
}: {
  brandId: string;
  brandName: string;
  agencyName: string;
  email: string | null;
  role: string;
  children: ReactNode;
}) {
  const base = `/portal/${brandId}`;
  const nav: NavSection[] = [
    {
      section: brandName,
      items: [
        { href: base, label: "Brand overview", icon: LayoutDashboard, exact: true },
        { href: `${base}/catalogue`, label: "Catalogue & listings", icon: Package },
        { href: `${base}/performance`, label: "Sales & performance", icon: BarChart3 },
        { href: `${base}/inventory`, label: "Inventory & fulfilment", icon: Boxes },
        { href: `${base}/returns`, label: "Returns & RTO", icon: Undo2 },
        { href: `${base}/recommendations`, label: "AI recommendations", icon: Sparkles },
      ],
    },
    {
      section: `Work with ${agencyName}`,
      items: [
        { href: `${base}/work`, label: "Approvals & reports", icon: CheckCircle2 },
        { href: `${base}/documents`, label: "Documents", icon: FolderUp },
        { href: `${base}/requests`, label: "Requests", icon: MessageSquarePlus },
      ],
    },
  ];
  return (
    <Shell nav={nav} organizationName={brandName} email={email} role={role}>
      {children}
    </Shell>
  );
}
