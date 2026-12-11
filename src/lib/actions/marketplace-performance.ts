"use server";

import { revalidatePath } from "next/cache";
import { healthCheckSchema } from "@/lib/validation/marketplace-performance";
import { fieldErrorsOf, uuidSchema, type ActionResult } from "@/lib/validation/shared";
import { addHealthCheck, deleteHealthCheck, generatePerformanceReport } from "@/lib/services/marketplace-performance";
import { logActivity } from "@/lib/services/activity";
import { MARKETPLACE_LABELS } from "@/lib/domain/marketplace-report";
import { withWriteAccess } from "./shared";

export async function addHealthCheckAction(input: unknown): Promise<ActionResult> {
  const parsed = healthCheckSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Some values are invalid.", fieldErrors: fieldErrorsOf(parsed.error) };
  return withWriteAccess(async ({ ws, supabase }) => {
    await addHealthCheck(supabase, ws, parsed.data);
    await logActivity(supabase, ws, {
      entityType: "brand",
      entityId: parsed.data.brand_id,
      action: "marketplace_health_check",
      summary: `Added a ${MARKETPLACE_LABELS[parsed.data.marketplace]} account health check`,
    });
    revalidatePath(`/performance/${parsed.data.brand_id}`);
    return { ok: true, message: "Health check saved." };
  });
}

export async function deleteHealthCheckAction(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid health check." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const brandId = await deleteHealthCheck(supabase, ws, parsed.data);
    revalidatePath(`/performance/${brandId}`);
    return { ok: true, message: "Health check removed." };
  });
}

export async function writePerformanceReportAction(brandId: string): Promise<ActionResult<{ reused: boolean }>> {
  const parsed = uuidSchema.safeParse(brandId);
  if (!parsed.success) return { ok: false, error: "Invalid brand." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await generatePerformanceReport(supabase, ws, parsed.data);
    if (!result.reused) {
      await logActivity(supabase, ws, { entityType: "brand", entityId: parsed.data, action: "performance_report", summary: "Wrote a marketplace performance report" });
    }
    revalidatePath(`/performance/${parsed.data}`);
    return { ok: true, data: result, message: result.reused ? "The report is already up to date." : "Report written." };
  });
}
