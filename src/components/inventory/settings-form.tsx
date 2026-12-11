"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { saveInventorySettingsAction } from "@/lib/actions/inventory";
import { SETTING_LIMITS, type InventorySettings } from "@/lib/domain/inventory";

const HINTS: Record<keyof typeof SETTING_LIMITS, string> = {
  leadTimeDays: "From placing a supplier order to stock in your warehouse. A Lead time column in the stock sheet overrides it per SKU.",
  safetyDays: "Buffer for late deliveries or a sales spike.",
  orderCoverDays: "Days of sales a new supplier order should last once it arrives.",
  overstockDays: "More days of stock than this is flagged as overstock.",
  marketplaceCoverDays: "Days of sales to keep at Amazon FBA and Flipkart warehouses.",
  transferDays: "From your warehouse to live stock at Amazon FBA or Flipkart.",
};

export function InventorySettingsForm({ brandId, settings, disabled }: { brandId: string; settings: InventorySettings; disabled: boolean }) {
  const router = useRouter();
  const [values, setValues] = useState(() => Object.fromEntries(Object.keys(SETTING_LIMITS).map((k) => [k, String(settings[k as keyof typeof SETTING_LIMITS])])));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      setError(null);
      setNotice(null);
      const res = await saveInventorySettingsAction({ brand_id: brandId, ...values });
      if (!res.ok) return setError(res.error);
      setNotice(res.message ?? "Saved.");
      router.refresh();
    });
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {(Object.keys(SETTING_LIMITS) as (keyof typeof SETTING_LIMITS)[]).map((k) => (
          <Field key={k} label={`${SETTING_LIMITS[k].label} (days)`} htmlFor={`inv-${k}`} hint={HINTS[k]}>
            <Input
              id={`inv-${k}`}
              type="number"
              inputMode="numeric"
              min={SETTING_LIMITS[k].min}
              max={SETTING_LIMITS[k].max}
              step={1}
              value={values[k]}
              disabled={disabled}
              onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))}
            />
          </Field>
        ))}
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {disabled ? null : (
        <Button type="button" onClick={save} disabled={pending}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />} Save settings
        </Button>
      )}
    </div>
  );
}
