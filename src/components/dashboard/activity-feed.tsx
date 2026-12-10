import { Building2, ClipboardList, FileUp, Package, ScanSearch, Sparkles } from "lucide-react";
import { formatDateTime, timeAgo } from "@/lib/domain/format";
import type { Enums } from "@/types/database";

const ICONS: Record<Enums<"activity_entity">, typeof Building2> = {
  brand: Building2,
  product: Package,
  product_import: FileUp,
  audit_job: ScanSearch,
  task: ClipboardList,
  organization: Sparkles,
};

export type ActivityItem = {
  id: number;
  entity_type: Enums<"activity_entity">;
  summary: string;
  created_at: string;
};

export function ActivityFeed({ items }: { items: ActivityItem[] }) {
  return (
    <ol className="divide-y divide-line">
      {items.map((item) => {
        const Icon = ICONS[item.entity_type] ?? Sparkles;
        return (
          <li key={item.id} className="flex items-start gap-3 px-5 py-3">
            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-canvas text-navy-700">
              <Icon className="size-3.5" aria-hidden />
            </span>
            <p className="min-w-0 flex-1 text-sm text-navy-800">{item.summary}</p>
            <time dateTime={item.created_at} title={formatDateTime(item.created_at)} className="shrink-0 text-xs text-muted">
              {timeAgo(item.created_at)}
            </time>
          </li>
        );
      })}
    </ol>
  );
}
