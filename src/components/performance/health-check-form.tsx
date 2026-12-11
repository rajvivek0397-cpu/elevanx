"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { addHealthCheckAction } from "@/lib/actions/marketplace-performance";
import { MARKETPLACE_LABELS, MARKETPLACES, type Marketplace } from "@/lib/domain/marketplace-report";

const FIELDS = [
  { key: "seller_rating", label: "Seller rating (out of 5)", step: "0.1", hint: "Amazon: Seller Feedback rating. Flipkart: Seller rating in Seller Hub." },
  { key: "product_rating", label: "Average product rating (out of 5)", step: "0.1", hint: "The star rating shoppers see, averaged over the main products." },
  { key: "ratings_count", label: "Number of ratings", step: "1", hint: "Total ratings or reviews on the main products." },
  { key: "order_defect_pct", label: "Order defect rate (%)", step: "0.01", hint: "Amazon limit: under 1%." },
  { key: "cancellation_pct", label: "Cancellation rate (%)", step: "0.01", hint: "Amazon limit: under 2.5%." },
  { key: "late_dispatch_pct", label: "Late dispatch rate (%)", step: "0.01", hint: "Amazon limit: under 4%." },
  { key: "account_health_score", label: "Account Health Rating (Amazon)", step: "1", hint: "0 to 1000. 200 or more is healthy." },
] as const;

type Key = (typeof FIELDS)[number]["key"];

/** Type in the account health and ratings shown in Seller Central or Flipkart Seller Hub. */
export function HealthCheckForm({ brandId }: { brandId: string }) {
  const router = useRouter();
  const [marketplace, setMarketplace] = useState<Marketplace>("amazon");
  const [checkedOn, setCheckedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [values, setValues] = useState<Record<Key | "note", string>>(() => ({ ...Object.fromEntries(FIELDS.map((f) => [f.key, ""])), note: "" }) as Record<Key | "note", string>);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[] | undefined>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      setError(null);
      setNotice(null);
      setFieldErrors({});
      const res = await addHealthCheckAction({ brand_id: brandId, marketplace, checked_on: checkedOn, ...values });
      if (!res.ok) {
        setError(res.error);
        setFieldErrors(res.fieldErrors ?? {});
        return;
      }
      setNotice(res.message ?? "Saved.");
      setValues((v) => Object.fromEntries(Object.keys(v).map((k) => [k, ""])) as typeof v);
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Marketplace" htmlFor="hc-marketplace">
          <Select id="hc-marketplace" value={marketplace} onChange={(e) => setMarketplace(e.target.value as Marketplace)}>
            {MARKETPLACES.map((m) => (
              <option key={m} value={m}>
                {MARKETPLACE_LABELS[m]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Checked on" htmlFor="hc-date" error={fieldErrors.checked_on}>
          <Input id="hc-date" type="date" value={checkedOn} onChange={(e) => setCheckedOn(e.target.value)} />
        </Field>
      </div>
      <p className="text-xs text-muted">Fill in what you can see; leave the rest empty.</p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {FIELDS.filter((f) => marketplace === "amazon" || f.key !== "account_health_score").map((f) => (
          <Field key={f.key} label={f.label} htmlFor={`hc-${f.key}`} hint={f.hint} error={fieldErrors[f.key]}>
            <Input
              id={`hc-${f.key}`}
              type="number"
              inputMode="decimal"
              min={0}
              step={f.step}
              value={values[f.key]}
              invalid={Boolean(fieldErrors[f.key])}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
            />
          </Field>
        ))}
      </div>
      <Field label="Note (optional)" htmlFor="hc-note" hint="For example: two policy warnings open, or a listing taken down." error={fieldErrors.note}>
        <Input id="hc-note" maxLength={300} value={values.note} onChange={(e) => setValues((v) => ({ ...v, note: e.target.value }))} />
      </Field>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <Button type="button" onClick={save} disabled={pending}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />} Save health check
      </Button>
    </div>
  );
}
