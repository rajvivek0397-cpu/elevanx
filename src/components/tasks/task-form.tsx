"use client";

import { useActionState, useEffect, useRef } from "react";
import { Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { createTaskAction } from "@/lib/actions/tasks";

export function TaskForm({ brandId }: { brandId: string }) {
  const [state, action] = useActionState(createTaskAction, null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);

  const fe = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <form ref={formRef} action={action} className="border-t border-line px-5 py-4">
      <input type="hidden" name="brand_id" value={brandId} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="task-title" className="sr-only">
          Task
        </label>
        <Input id="task-title" name="title" placeholder="Add a task, e.g. Collect GST certificate" required minLength={2} maxLength={200} invalid={!!fe?.title} />
        <label htmlFor="task-due" className="sr-only">
          Due date
        </label>
        <Input id="task-due" name="due_date" type="date" className="sm:w-40" invalid={!!fe?.due_date} />
        <SubmitButton size="md" variant="secondary" pendingText="Adding…">
          Add task
        </SubmitButton>
      </div>
      {state && !state.ok ? <p className="mt-2 text-xs text-red-600">{fe?.title?.[0] ?? fe?.due_date?.[0] ?? state.error}</p> : null}
    </form>
  );
}
