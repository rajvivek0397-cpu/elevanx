import { cn } from "@/lib/cn";
import { Badge, type BadgeTone } from "@/components/ui/badge";

export function scoreTone(score: number): BadgeTone {
  return score >= 80 ? "green" : score >= 50 ? "amber" : "red";
}

/** A 0-100 score as a coloured pill. */
export function ScorePill({ score, className }: { score: number | null; className?: string }) {
  if (score === null) return <span className="text-muted">—</span>;
  return (
    <Badge tone={scoreTone(score)} className={cn("tabular-nums", className)}>
      {score}/100
    </Badge>
  );
}

const RUN_STATUS: Record<string, { tone: BadgeTone; label: string }> = {
  analysed: { tone: "blue", label: "Rules checked" },
  ai_running: { tone: "orange", label: "AI in progress" },
  completed: { tone: "green", label: "Complete" },
  failed: { tone: "red", label: "AI step failed" },
};

export function RunStatusBadge({ status }: { status: string }) {
  const s = RUN_STATUS[status] ?? { tone: "neutral" as const, label: status };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
