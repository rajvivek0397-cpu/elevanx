"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { saveAdsSettingsAction } from "@/lib/actions/ads";
import { ADS_SETTING_LIMITS, type AdsSettings } from "@/lib/domain/ads";

const HINTS: Record<keyof typeof ADS_SETTING_LIMITS, string> = {
  targetAcosPct: "The ad spend you accept per ₹100 of ad sales. Usually a little below your margin before ads.",
  negateMinClicks: "A search term with this many clicks and no order is suggested as a negative keyword.",
  negateMinSpend: "…or one that spent this many rupees without an order.",
  scaleMinOrders: "A term, SKU or campaign needs this many orders, and ACoS at most three-quarters of the target, before it is suggested for scaling.",
};

export function AdsSettingsForm({ brandId, settings, disabled }: { brandId: string; settings: AdsSettings; disabled: boolean }) {
  const router = useRouter();
  const keys = Object.keys(ADS_SETTING_LIMITS) as (keyof typeof ADS_SETTING_LIMITS)[];
  const [values, setValues] = useState(() => Object.fromEntries(keys.map((k) => [k, String(settings[k])])));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      setError(null);
      setNotice(null);
      const res = await saveAdsSettingsAction({ brand_id: brandId, ...values });
      if (!res.ok) return setError(res.error);
      setNotice(res.message ?? "Saved.");
      router.refresh();
    });
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {keys.map((k) => (
          <Field key={k} label={`${ADS_SETTING_LIMITS[k].label} (${ADS_SETTING_LIMITS[k].unit})`} htmlFor={`ads-${k}`} hint={HINTS[k]}>
            <Input
              id={`ads-${k}`}
              type="number"
              inputMode="numeric"
              min={ADS_SETTING_LIMITS[k].min}
              max={ADS_SETTING_LIMITS[k].max}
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
