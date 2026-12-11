import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, FileUp, Package, Pencil, Plus } from "lucide-react";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { FilterBar } from "@/components/ui/filter-bar";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { DeleteProductButton } from "@/components/products/delete-product-button";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listBrandOptions } from "@/lib/services/brands";
import { listProductCategories, listProducts, listRecentImports } from "@/lib/services/products";
import { productFilterSchema } from "@/lib/validation/product";
import { discountPercent, formatDateTime, formatINR, formatNumber } from "@/lib/domain/format";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Product catalogue" };

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const filter = productFilterSchema.parse({
    q: typeof sp.q === "string" ? sp.q : undefined,
    category: typeof sp.category === "string" ? sp.category : undefined,
    brand: typeof sp.brand === "string" ? sp.brand : undefined,
    page: typeof sp.page === "string" ? sp.page : undefined,
  });

  const ws = await requireWorkspace();
  const supabase = await createClient();
  const [{ products, total, pageSize }, categories, brands, imports] = await Promise.all([
    listProducts(supabase, ws, filter),
    listProductCategories(supabase),
    listBrandOptions(supabase, ws),
    listRecentImports(supabase, ws, 5),
  ]);

  const filtered = Boolean(filter.q || filter.category || filter.brand);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const pageHref = (page: number) => {
    const params = new URLSearchParams();
    if (filter.q) params.set("q", filter.q);
    if (filter.category) params.set("category", filter.category);
    if (filter.brand) params.set("brand", filter.brand);
    if (page > 1) params.set("page", String(page));
    const s = params.toString();
    return s ? `/products?${s}` : "/products";
  };

  return (
    <>
      <PageHeader
        eyebrow="Catalogue"
        title="Product catalogue"
        description="SKUs across all brands, with MRP and selling price in rupees."
        actions={
          ws.canWrite ? (
            <>
              <ButtonLink href={filter.brand ? `/products/import?brand=${filter.brand}` : "/products/import"} variant="secondary">
                <FileUp className="size-4" aria-hidden />
                Upload CSV
              </ButtonLink>
              <ButtonLink href={filter.brand ? `/products/new?brand=${filter.brand}` : "/products/new"}>
                <Plus className="size-4" aria-hidden />
                Add product
              </ButtonLink>
            </>
          ) : null
        }
      />

      <FilterBar resetHref="/products" active={filtered}>
        <label htmlFor="q" className="sr-only">
          Search by SKU
        </label>
        <Input id="q" name="q" defaultValue={filter.q} placeholder="Search by SKU" className="font-mono placeholder:font-sans sm:w-56" />
        <label htmlFor="category" className="sr-only">
          Category
        </label>
        <Select id="category" name="category" defaultValue={filter.category ?? ""} className="sm:w-48">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
        <label htmlFor="brand" className="sr-only">
          Brand
        </label>
        <Select id="brand" name="brand" defaultValue={filter.brand ?? ""} className="sm:w-48">
          <option value="">All brands</option>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
      </FilterBar>

      <Card>
        {products.length === 0 ? (
          <EmptyState
            icon={Package}
            title={filtered ? "No products match these filters" : "No products yet"}
            description={filtered ? "Try another SKU, category or brand." : "Upload a CSV or add products one at a time."}
            action={
              !filtered && ws.canWrite ? (
                <ButtonLink href="/products/import">
                  <FileUp className="size-4" aria-hidden /> Upload CSV
                </ButtonLink>
              ) : null
            }
          />
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-line bg-canvas/60 text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th scope="col" className="px-5 py-3 font-semibold">SKU</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Product</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Brand</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Category</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">MRP</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">Selling price</th>
                  {ws.canWrite ? <th scope="col" className="px-5 py-3"><span className="sr-only">Actions</span></th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {products.map((p) => {
                  const off = discountPercent(p.mrp, p.selling_price);
                  return (
                    <tr key={p.id} className="hover:bg-canvas/60">
                      <td className="whitespace-nowrap px-5 py-4 font-mono text-xs font-medium text-navy-900">{p.sku}</td>
                      <td className="max-w-[260px] truncate px-5 py-3 text-navy-800" title={p.name}>
                        {p.name}
                      </td>
                      <td className="px-5 py-4">
                        <Link href={`/brands/${p.brand_id}`} className="text-navy-800 hover:text-brand-600">
                          {p.brands?.name}
                        </Link>
                      </td>
                      <td className="px-5 py-4 text-navy-800">{p.category ?? <span className="text-muted">—</span>}</td>
                      <td className="px-5 py-4 text-right tabular-nums text-muted">{formatINR(p.mrp)}</td>
                      <td className="px-5 py-4 text-right tabular-nums">
                        <span className="font-medium text-navy-900">{formatINR(p.selling_price)}</span>
                        {off > 0 ? (
                          <Badge tone="green" className="ml-2">
                            {off}% off
                          </Badge>
                        ) : null}
                      </td>
                      {ws.canWrite ? (
                        <td className="px-5 py-4">
                          <div className="flex items-center justify-end gap-1">
                            <Link href={`/products/${p.id}/edit`} className="rounded-md p-1.5 text-muted hover:bg-canvas hover:text-navy-900" aria-label={`Edit ${p.sku}`}>
                              <Pencil className="size-4" />
                            </Link>
                            <DeleteProductButton productId={p.id} sku={p.sku} />
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {total > 0 ? (
          <div className="flex items-center justify-between border-t border-line px-5 py-3 text-sm text-muted">
            <span>
              {formatNumber((filter.page - 1) * pageSize + 1)}–{formatNumber(Math.min(filter.page * pageSize, total))} of {formatNumber(total)}
            </span>
            <div className="flex gap-1">
              <Link
                href={pageHref(filter.page - 1)}
                aria-disabled={filter.page <= 1}
                className={cn(buttonClass("secondary", "sm"), filter.page <= 1 && "pointer-events-none opacity-50")}
              >
                <ChevronLeft className="size-4" aria-hidden /> Prev
              </Link>
              <Link
                href={pageHref(filter.page + 1)}
                aria-disabled={filter.page >= pages}
                className={cn(buttonClass("secondary", "sm"), filter.page >= pages && "pointer-events-none opacity-50")}
              >
                Next <ChevronRight className="size-4" aria-hidden />
              </Link>
            </div>
          </div>
        ) : null}
      </Card>

      {imports.length ? (
        <Card className="mt-6">
          <CardHeader title="Recent CSV imports" />
          <ul className="divide-y divide-line text-sm">
            {imports.map((imp) => (
              <li key={imp.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium text-navy-900">{imp.file_name}</p>
                  <p className="text-xs text-muted">
                    {imp.brands?.name} · {formatDateTime(imp.created_at)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone="green">{imp.imported_rows} imported</Badge>
                  {imp.duplicate_rows ? <Badge tone="amber">{imp.duplicate_rows} duplicates</Badge> : null}
                  {imp.invalid_rows ? <Badge tone="red">{imp.invalid_rows} invalid</Badge> : null}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}
