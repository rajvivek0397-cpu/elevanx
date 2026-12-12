"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Building2, Loader2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { safeAction } from "@/components/ui/safe-action";
import { convertToBrandAction } from "@/lib/actions/sales";
import { BRAND_CATEGORIES } from "@/lib/domain/constants";

/** Adds a won prospect as a brand, so onboarding and the other agents can start. */
export function ConvertToBrand({ id, guess }: { id: string; guess: string }) {
  const router = useRouter();
  const [category, setCategory] = useState(guess);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      setError(null);
      const res = await safeAction(() => convertToBrandAction({ id, category }));
      if (!res.ok) return setError(res.error);
      if (res.data) router.push(`/brands/${res.data.brandId}`);
    });
  return (
    <div className="space-y-3">
      <Field label="Brand category" htmlFor="cv-cat">
        <Select id="cv-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
          {BRAND_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
      </Field>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button type="button" onClick={run} disabled={pending}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Building2 className="size-4" aria-hidden />} Mark as won and add as a brand
      </Button>
    </div>
  );
}
