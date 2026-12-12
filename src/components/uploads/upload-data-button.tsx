import { Upload } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import type { AgentKey } from "@/lib/domain/data-uploads";

/** "Upload data" on an agent page: opens the Data uploads hub with this agent's files highlighted. */
export function UploadDataButton({ agent, brandId, variant = "secondary" }: { agent: AgentKey; brandId?: string; variant?: "primary" | "secondary" }) {
  return (
    <ButtonLink href={brandId ? `/uploads/${brandId}?agent=${agent}` : `/uploads?agent=${agent}`} variant={variant}>
      <Upload className="size-4" aria-hidden /> Upload data
    </ButtonLink>
  );
}
