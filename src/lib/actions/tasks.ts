"use server";

import { revalidatePath } from "next/cache";
import { taskInputSchema, taskStatusSchema } from "@/lib/validation/task";
import { fieldErrorsOf, type ActionResult } from "@/lib/validation/shared";
import { createTask, setTaskStatus } from "@/lib/services/tasks";
import { logActivity } from "@/lib/services/activity";
import { TASK_STATUS_LABELS } from "@/lib/domain/constants";
import { formToObject, withWriteAccess } from "./shared";

export async function createTaskAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = taskInputSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the task details.", fieldErrors: fieldErrorsOf(parsed.error) };

  return withWriteAccess(async ({ ws, supabase }) => {
    const task = await createTask(supabase, ws, parsed.data);
    await logActivity(supabase, ws, { entityType: "task", entityId: task.id, action: "created", summary: `Added task: ${task.title}` });
    revalidatePath("/dashboard");
    if (parsed.data.brand_id) revalidatePath(`/brands/${parsed.data.brand_id}`);
    return { ok: true, message: "Task added." };
  });
}

export async function setTaskStatusAction(input: { taskId: string; status: string }): Promise<ActionResult> {
  const parsed = taskStatusSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid task status." };

  return withWriteAccess(async ({ ws, supabase }) => {
    const task = await setTaskStatus(supabase, ws, parsed.data.taskId, parsed.data.status);
    await logActivity(supabase, ws, {
      entityType: "task",
      entityId: task.id,
      action: "status_changed",
      summary: `Task "${task.title}" marked ${TASK_STATUS_LABELS[parsed.data.status].toLowerCase()}`,
    });
    revalidatePath("/dashboard");
    if (task.brand_id) revalidatePath(`/brands/${task.brand_id}`);
    return { ok: true };
  });
}
