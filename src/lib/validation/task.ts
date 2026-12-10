import { z } from "zod";
import { emptyToUndefined } from "./shared";

export const taskInputSchema = z.object({
  brand_id: z.preprocess(emptyToUndefined, z.uuid().optional()),
  title: z.string().trim().min(2, "Task needs a short title").max(200),
  due_date: z.preprocess(emptyToUndefined, z.iso.date({ error: "Enter a valid date" }).optional()),
});

export const taskStatusSchema = z.object({
  taskId: z.uuid(),
  status: z.enum(["open", "in_progress", "done"]),
});
