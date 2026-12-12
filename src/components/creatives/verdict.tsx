import { Badge, type BadgeTone } from "@/components/ui/badge";
import type { ImageVerdict } from "@/lib/domain/creative-intelligence";

export const VERDICT: Record<ImageVerdict, { label: string; tone: BadgeTone }> = {
  pass: { label: "Passes", tone: "green" },
  warn: { label: "Warnings", tone: "amber" },
  fail: { label: "Fails", tone: "red" },
};

export function VerdictBadge({ verdict, prefix }: { verdict: ImageVerdict | null; prefix?: string }) {
  if (!verdict) return <Badge tone="neutral">{prefix ? `${prefix}: ` : ""}No image</Badge>;
  return (
    <Badge tone={VERDICT[verdict].tone}>
      {prefix ? `${prefix}: ` : ""}
      {VERDICT[verdict].label}
    </Badge>
  );
}
