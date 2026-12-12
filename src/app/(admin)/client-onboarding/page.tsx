import type { Metadata } from "next";
import Link from "next/link";
import { Building2, ClipboardList, FolderPlus, Plus, Send } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { OnboardingBadge } from "@/components/status-badges";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listOnboardingBrands } from "@/lib/services/client-onboarding";

export const metadata: Metadata = { title: "Client onboarding" };

const STEPS = [
  { icon: Building2, title: "Add the brand", text: "Name, website, category and the main contact. Then fill in company details: GSTIN, trademark, brand story and target customer." },
  { icon: ClipboardList, title: "Collect the data", text: "SKU sheet, photos, marketplace accounts, reports, costs and stock, each uploaded where the matching agent uses it. The checklist ticks itself." },
  { icon: Send, title: "Ask the client", text: "Claude writes an email and a WhatsApp message asking for exactly what is still missing. Never passwords." },
  { icon: FolderPlus, title: "Set up the workspace", text: "Onboarding tasks for every gap, the brand's marketplaces saved for the other agents, and the brand moved to In progress." },
];

export default async function ClientOnboardingPage() {
  const ws = await requireWorkspace();
  const brands = await listOnboardingBrands(await createClient(), ws);

  return (
    <>
      <PageHeader
        eyebrow="AI agent"
        title="Client onboarding"
        description="Everything ElevanX needs from a new brand in one checklist: company details, SKU master, photos and descriptions, marketplace accounts, pricing, margins and stock, then a ready brand workspace."
        actions={
          ws.canWrite ? (
            <ButtonLink href="/brands/new">
              <Plus className="size-4" aria-hidden /> New client
            </ButtonLink>
          ) : null
        }
      />

      <ol className="mb-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <li key={title} className="relative rounded-2xl border border-line/80 bg-surface p-5 shadow-card">
            <div className="flex items-center justify-between">
              <span className="flex size-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="font-display text-sm font-extrabold text-navy-900/15">0{i + 1}</span>
            </div>
            <p className="mt-4 font-display text-sm font-bold text-navy-900">{title}</p>
            <p className="mt-1 text-sm text-muted">{text}</p>
          </li>
        ))}
      </ol>

      <Card>
        <CardHeader title="Choose a brand" description="Progress counts every checklist item; items marked “not needed” are left out." />
        {brands.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">Brand</th>
                  <th scope="col" className="px-6 py-3 font-medium">Status</th>
                  <th scope="col" className="px-6 py-3 font-medium">Checklist</th>
                  <th scope="col" className="px-6 py-3 font-medium">Workspace</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {brands.map((b) => (
                  <tr key={b.id} className="hover:bg-canvas/60">
                    <td className="px-6 py-3">
                      <Link href={`/client-onboarding/${b.id}`} className="font-medium text-brand-600 hover:text-brand-700">
                        {b.name}
                      </Link>
                      <span className="block text-xs text-muted">{b.category}</span>
                    </td>
                    <td className="px-6 py-3">
                      <OnboardingBadge status={b.status} />
                    </td>
                    <td className="px-6 py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-2 w-28 overflow-hidden rounded-full bg-canvas" aria-hidden>
                          <div className="h-full rounded-full bg-brand-500" style={{ width: `${b.progress}%` }} />
                        </div>
                        <span className="tabular-nums text-muted">
                          {b.progress}% · {b.done} of {b.total}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-3">{b.workspaceReady ? <Badge tone="green">Set up</Badge> : <span className="text-muted">Not yet</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Building2} title="Add your first client" description="Onboarding runs per brand." action={<ButtonLink href="/brands/new">New client</ButtonLink>} />
        )}
      </Card>
    </>
  );
}
