import type { Metadata } from "next";
import { Suspense } from "react";
import { Activity, Building2, CheckCircle2, ClipboardList, Hourglass, Package, Plus, ScanSearch } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { MonthlyBrandsChart, StatusChart } from "@/components/dashboard/charts";
import { ActivityFeed } from "@/components/dashboard/activity-feed";
import { BrandOverview, BrandOverviewSkeleton } from "@/components/dashboard/brand-overview";
import { TaskList } from "@/components/tasks/task-list";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getDashboardData } from "@/lib/services/dashboard";
import { listTasks } from "@/lib/services/tasks";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const [data, tasks] = await Promise.all([getDashboardData(supabase, ws), listTasks(supabase, ws, { openOnly: true, limit: 6 })]);
  const { kpis } = data;
  const hasBrands = kpis.totalBrands > 0;

  return (
    <>
      <PageHeader
        eyebrow="Workspace overview"
        title="Dashboard"
        description={`Overview of ${ws.organization.name}: how each brand is doing across the agents, and your onboarding pipeline. All figures come from your workspace data.`}
        actions={
          ws.canWrite ? (
            <ButtonLink href="/brands/new">
              <Plus className="size-4" aria-hidden />
              Add brand
            </ButtonLink>
          ) : null
        }
      />

      {hasBrands ? (
        <Suspense fallback={<BrandOverviewSkeleton />}>
          <BrandOverview ws={ws} />
        </Suspense>
      ) : null}

      {hasBrands ? (
        <h2 className="mb-4 font-display text-lg font-bold tracking-tight text-navy-900">Workspace</h2>
      ) : null}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
        <StatCard label="Onboarded brands" value={kpis.onboardedBrands} icon={CheckCircle2} hint={`of ${kpis.totalBrands} brands in total`} href="/brands?status=completed" />
        <StatCard label="Registered SKUs" value={kpis.totalSkus} icon={Package} hint="Across all brand catalogues" href="/products" />
        <StatCard label="Pending onboarding" value={kpis.pendingOnboarding} icon={Hourglass} hint="Not started or in progress" href="/brands?status=pending" />
        <StatCard label="Completed audits" value={kpis.completedAudits} icon={ScanSearch} hint="Brand health audits finished" href="/audits" />
        <StatCard label="Pending tasks" value={kpis.pendingTasks} icon={ClipboardList} hint="Open or in progress" />
        <StatCard label="Total brands" value={kpis.totalBrands} icon={Building2} hint="In this workspace" href="/brands" />
      </div>

      {hasBrands ? (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Brands by onboarding status" description="Current status of every brand" />
            <CardBody>
              <StatusChart data={data.statusCounts} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Brands added per month" description="Last six months" />
            <CardBody>
              <MonthlyBrandsChart data={data.brandsByMonth} />
            </CardBody>
          </Card>
        </div>
      ) : (
        <Card className="mt-6">
          <EmptyState
            icon={Building2}
            title="No brands yet"
            description="Add your first brand to start tracking onboarding, catalogues and audits. Charts appear once there is data."
            action={ws.canWrite ? <ButtonLink href="/brands/new">Add your first brand</ButtonLink> : null}
          />
        </Card>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Recent activity" description="Latest changes in this workspace" />
          {data.activity.length ? (
            <ActivityFeed items={data.activity} />
          ) : (
            <EmptyState icon={Activity} title="No activity yet" description="Changes to brands, products, audits and tasks will appear here." />
          )}
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Pending tasks" description="Open work across brands" />
          <TaskList tasks={tasks} canWrite={ws.canWrite} showBrand emptyText="No pending tasks. Add tasks from a brand's profile." />
        </Card>
      </div>
    </>
  );
}
