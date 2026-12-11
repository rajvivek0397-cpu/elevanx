import { getWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getApprovedListings } from "@/lib/services/listing-content";
import { listingsToCsv } from "@/lib/domain/listing-content";
import { uuidSchema } from "@/lib/validation/shared";

// Downloads the approved listing content of one analysis as a CSV file.
export async function GET(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  if (!uuidSchema.safeParse(runId).success) return new Response("Not found", { status: 404 });
  const ws = await getWorkspace();
  if (!ws) return new Response("Please sign in again.", { status: 401 });

  const result = await getApprovedListings(await createClient(), ws, runId);
  if (!result) return new Response("Not found", { status: 404 });

  const brand = (result.run.brands?.name ?? "brand").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "brand";
  const date = new Date().toISOString().slice(0, 10);
  return new Response(listingsToCsv(result.rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${brand}-approved-listings-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
