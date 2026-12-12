import { getWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { exportRows, getCatalogue } from "@/lib/services/listing-content";
import { catalogueToCsv, missingDetailsToCsv } from "@/lib/domain/listing-content";
import { LISTING_MARKETPLACES, type ListingMarketplace } from "@/lib/domain/marketplace-templates";
import { uuidSchema } from "@/lib/validation/shared";

// Downloads one analysis as a CSV file:
//   ?marketplace=amazon|flipkart  the listing catalogue in that marketplace's template
//   &scope=all                    include drafts, marked "Pending approval" (default: approved only)
//   ?kind=missing                 a sheet of details the brand still has to give, to send to them
export async function GET(request: Request, { params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  if (!uuidSchema.safeParse(runId).success) return new Response("Not found", { status: 404 });
  const ws = await getWorkspace();
  if (!ws) return new Response("Please sign in again.", { status: 401 });

  const result = await getCatalogue(await createClient(), ws, runId);
  if (!result) return new Response("Not found", { status: 404 });

  const url = new URL(request.url);
  const brand = (result.run.brands?.name ?? "brand").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "brand";
  const date = new Date().toISOString().slice(0, 10);
  const send = (csv: string, name: string) =>
    new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });

  if (url.searchParams.get("kind") === "missing") {
    return send(missingDetailsToCsv(result.rows), `${brand}-missing-product-details-${date}.csv`);
  }
  const m = url.searchParams.get("marketplace") ?? "amazon";
  if (!(LISTING_MARKETPLACES as readonly string[]).includes(m)) return new Response("Unknown marketplace", { status: 400 });
  const marketplace = m as ListingMarketplace;
  const all = url.searchParams.get("scope") === "all";
  return send(catalogueToCsv(exportRows(result.rows, all), marketplace), `${brand}-${marketplace}-${all ? "catalogue" : "approved-listings"}-${date}.csv`);
}
