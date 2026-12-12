import { Badge, type BadgeTone } from "@/components/ui/badge";

const REQUEST: Record<string, { label: string; tone: BadgeTone }> = {
  open: { label: "New", tone: "orange" },
  in_progress: { label: "In progress", tone: "blue" },
  done: { label: "Done", tone: "green" },
  declined: { label: "Declined", tone: "neutral" },
};

const APPROVAL: Record<string, { label: string; tone: BadgeTone }> = {
  pending: { label: "Waiting for approval", tone: "amber" },
  approved: { label: "Approved", tone: "green" },
  changes_requested: { label: "Changes requested", tone: "red" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

export function RequestStatusBadge({ status }: { status: string }) {
  const s = REQUEST[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function ApprovalStatusBadge({ status }: { status: string }) {
  const s = APPROVAL[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
