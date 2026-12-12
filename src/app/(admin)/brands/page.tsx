import type { Metadata } from "next";
import Link from "next/link";
import { Building2, ExternalLink, Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { FilterBar } from "@/components/ui/filter-bar";
import { PageHeader } from "@/components/ui/page-header";
import { OnboardingBadge } from "@/components/status-badges";
import { DeleteBrandButton } from "@/components/brands/delete-brand-button";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listBrands } from "@/lib/services/brands";
import { canDeleteBrands, countryName, ONBOARDING_STATUSES, PENDING_ONBOARDING } from "@/lib/domain/constants";
import { formatDate, hostnameOf } from "@/lib/domain/format";
import { onboardingStatusSchema } from "@/lib/validation/brand";
import type { Enums } from "@/types/database";

export const metadata: Metadata = { title: "Brands" };

export default async function BrandsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 120) : "";
  const statusParam = typeof sp.status === "string" ? sp.status : "";
  const parsedStatus = onboardingStatusSchema.safeParse(statusParam);
  const statuses: Enums<"onboarding_status">[] | undefined =
    statusParam === "pending" ? PENDING_ONBOARDING : parsedStatus.success ? [parsedStatus.data] : undefined;

  const ws = await requireWorkspace();
  const brands = await listBrands(await createClient(), ws, { q: q || undefined, statuses });
  const filtered = Boolean(q || statuses);
  const canDelete = canDeleteBrands(ws.role);

  return (
    <>
      <PageHeader
        eyebrow="Clients"
        title="Brands"
        description="Every client brand in this workspace, with its onboarding status."
        actions={
          ws.canWrite ? (
            <ButtonLink href="/brands/new">
              <Plus className="size-4" aria-hidden />
              Add brand
            </ButtonLink>
          ) : null
        }
      />

      {sp.deleted === "1" ? (
        <Alert tone="success" className="mb-4">
          Brand deleted, along with its products, audits and tasks.
        </Alert>
      ) : null}

      <FilterBar resetHref="/brands" active={filtered}>
        <label htmlFor="q" className="sr-only">
          Search brands
        </label>
        <Input id="q" name="q" defaultValue={q} placeholder="Search by brand name" className="sm:w-72" />
        <label htmlFor="status" className="sr-only">
          Onboarding status
        </label>
        <Select id="status" name="status" defaultValue={statuses ? statusParam : ""} className="sm:w-52">
          <option value="">All statuses</option>
          <option value="pending">Pending onboarding</option>
          {ONBOARDING_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
      </FilterBar>

      <Card>
        {brands.length === 0 ? (
          <EmptyState
            icon={Building2}
            title={filtered ? "No brands match these filters" : "No brands yet"}
            description={filtered ? "Try a different search or status." : "Add a brand to start onboarding."}
            action={!filtered && ws.canWrite ? <ButtonLink href="/brands/new">Add brand</ButtonLink> : null}
          />
        ) : (
          <>
            {/* Desktop table */}
            <div className="relative hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-canvas/60 text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th scope="col" className="px-5 py-3 font-semibold">Brand</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Category</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Country</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Contact</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Status</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Added</th>
                    {canDelete ? (
                      <th scope="col" className="w-12 px-3 py-3">
                        <span className="sr-only">Actions</span>
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {brands.map((b) => (
                    <tr key={b.id} className="hover:bg-canvas/60">
                      <td className="px-5 py-4">
                        <Link href={`/brands/${b.id}`} className="font-medium text-navy-900 hover:text-brand-600">
                          {b.name}
                        </Link>
                        {b.website_url ? (
                          <a href={b.website_url} target="_blank" rel="noopener noreferrer nofollow" className="mt-0.5 flex items-center gap-1 text-xs text-muted hover:text-brand-600">
                            {hostnameOf(b.website_url)}
                            <ExternalLink className="size-3" aria-hidden />
                          </a>
                        ) : null}
                      </td>
                      <td className="px-5 py-4 text-navy-800">{b.category}</td>
                      <td className="px-5 py-4 text-navy-800">{countryName(b.country)}</td>
                      <td className="px-5 py-4 text-navy-800">
                        {b.contact_name ?? <span className="text-muted">—</span>}
                        {b.contact_email ? <span className="block text-xs text-muted">{b.contact_email}</span> : null}
                      </td>
                      <td className="px-5 py-4">
                        <OnboardingBadge status={b.onboarding_status} />
                      </td>
                      <td className="px-5 py-4 text-muted">{formatDate(b.created_at)}</td>
                      {canDelete ? (
                        <td className="px-3 py-4 text-right">
                          <DeleteBrandButton brandId={b.id} brandName={b.name} compact />
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Mobile list */}
            <ul className="divide-y divide-line md:hidden">
              {brands.map((b) => (
                <li key={b.id} className="flex items-center gap-1 pr-2">
                  <Link href={`/brands/${b.id}`} className="flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-navy-900">{b.name}</p>
                      <p className="truncate text-xs text-muted">
                        {b.category} · {countryName(b.country)}
                      </p>
                    </div>
                    <OnboardingBadge status={b.onboarding_status} />
                  </Link>
                  {canDelete ? <DeleteBrandButton brandId={b.id} brandName={b.name} compact /> : null}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
      {brands.length ? <p className="mt-3 text-xs text-muted">{brands.length} brand{brands.length === 1 ? "" : "s"}</p> : null}
    </>
  );
}
