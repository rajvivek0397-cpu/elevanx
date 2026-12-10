"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Select } from "@/components/ui/field";
import { updateBrandStatusAction } from "@/lib/actions/brands";
import { ONBOARDING_STATUSES } from "@/lib/domain/constants";
import type { Enums } from "@/types/database";

export function BrandStatusSelect({ brandId, status, disabled }: { brandId: string; status: Enums<"onboarding_status">; disabled?: boolean }) {
  const [value, setValue] = useState(status);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div>
      <label htmlFor="status-select" className="mb-1.5 block text-sm font-medium text-navy-800">
        Onboarding status
      </label>
      <div className="flex items-center gap-2">
        <Select
          id="status-select"
          value={value}
          disabled={disabled || pending}
          onChange={(e) => {
            const next = e.target.value as Enums<"onboarding_status">;
            const prev = value;
            setValue(next);
            setError(null);
            start(async () => {
              const res = await updateBrandStatusAction({ brandId, status: next });
              if (!res.ok) {
                setValue(prev);
                setError(res.error);
              }
            });
          }}
        >
          {ONBOARDING_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
        {pending ? <Loader2 className="size-4 animate-spin text-muted" aria-label="Saving" /> : null}
      </div>
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
