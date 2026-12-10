"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Check, Circle, Loader2 } from "lucide-react";
import { setTaskStatusAction } from "@/lib/actions/tasks";
import { formatDate } from "@/lib/domain/format";
import { TaskStatusBadge } from "@/components/status-badges";
import { cn } from "@/lib/cn";
import type { Enums } from "@/types/database";

export type TaskItem = {
  id: string;
  title: string;
  status: Enums<"task_status">;
  due_date: string | null;
  brand_id: string | null;
  brands: { name: string } | null;
};

function TaskRow({ task, canWrite, showBrand }: { task: TaskItem; canWrite: boolean; showBrand?: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const done = task.status === "done";
  const overdue = !done && task.due_date && task.due_date < new Date().toISOString().slice(0, 10);

  const toggle = () =>
    start(async () => {
      setError(null);
      const res = await setTaskStatusAction({ taskId: task.id, status: done ? "open" : "done" });
      if (!res.ok) setError(res.error);
    });

  return (
    <li className="flex items-start gap-3 px-5 py-3">
      <button
        type="button"
        onClick={toggle}
        disabled={!canWrite || pending}
        className={cn(
          "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors disabled:cursor-not-allowed",
          done ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300 text-transparent hover:border-brand-500",
        )}
        aria-label={done ? `Reopen task: ${task.title}` : `Mark done: ${task.title}`}
      >
        {pending ? <Loader2 className="size-3 animate-spin text-muted" /> : done ? <Check className="size-3" /> : <Circle className="size-2" />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm", done ? "text-muted line-through" : "text-navy-900")}>{task.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
          {showBrand && task.brands && task.brand_id ? (
            <Link href={`/brands/${task.brand_id}`} className="hover:text-brand-600">
              {task.brands.name}
            </Link>
          ) : null}
          {task.due_date ? <span className={overdue ? "font-medium text-red-600" : ""}>Due {formatDate(task.due_date)}</span> : null}
        </p>
        {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
      </div>
      {task.status === "in_progress" ? <TaskStatusBadge status={task.status} /> : null}
    </li>
  );
}

export function TaskList({
  tasks,
  canWrite,
  showBrand,
  emptyText,
}: {
  tasks: TaskItem[];
  canWrite: boolean;
  showBrand?: boolean;
  emptyText: string;
}) {
  if (!tasks.length) return <p className="px-5 py-8 text-center text-sm text-muted">{emptyText}</p>;
  return (
    <ul className="divide-y divide-line">
      {tasks.map((t) => (
        <TaskRow key={t.id} task={t} canWrite={canWrite} showBrand={showBrand} />
      ))}
    </ul>
  );
}
