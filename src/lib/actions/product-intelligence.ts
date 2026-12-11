"use server";

import { revalidatePath } from "next/cache";
import { intelligenceUploadSchema } from "@/lib/validation/product-intelligence";
import { uuidSchema, type ActionResult } from "@/lib/validation/shared";
import {
  createIntelligenceRun,
  runIntelligenceAiStep,
  type AiStepResult,
} from "@/lib/services/product-intelligence";
import { logActivity } from "@/lib/services/activity";
import { withWriteAccess } from "./shared";

/** Runs the rule-based checks on an uploaded SKU sheet and saves the results. */
export async function createIntelligenceRunAction(input: {
  brand_id: string;
  file_name: string;
  headers: string[];
  rows: Record<string, unknown>[];
}): Promise<ActionResult<{ id: string }>> {
  const parsed = intelligenceUploadSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid file." };

  return withWriteAccess(async ({ ws, supabase }) => {
    const run = await createIntelligenceRun(supabase, ws, parsed.data);
    await logActivity(supabase, ws, {
      entityType: "brand",
      entityId: parsed.data.brand_id,
      action: "product_intelligence",
      summary: `Analysed ${run.skuCount} SKUs from ${parsed.data.file_name} for ${run.brandName} (readiness ${run.averageReadiness}/100)`,
    });
    revalidatePath("/intelligence");
    revalidatePath(`/brands/${parsed.data.brand_id}`);
    return { ok: true, data: { id: run.id } };
  });
}

/** One unit of the AI step. The page calls this repeatedly until done. */
export async function runIntelligenceAiStepAction(runId: string): Promise<ActionResult<AiStepResult>> {
  const id = uuidSchema.safeParse(runId);
  if (!id.success) return { ok: false, error: "Invalid analysis." };

  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await runIntelligenceAiStep(supabase, ws, id.data);
    if (result.done) revalidatePath(`/intelligence/${id.data}`);
    return { ok: true, data: result };
  });
}
