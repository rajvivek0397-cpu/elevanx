"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Save, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { addCompetitorAction, deleteCompetitorAction, saveCostsAction } from "@/lib/actions/pricing";
import { COMPETITOR_MARKETPLACE_LABELS, COMPETITOR_MARKETPLACES } from "@/lib/domain/pricing";
import type { ActionResult } from "@/lib/validation/shared";

function useSubmit() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (fn: () => Promise<ActionResult>, onOk?: () => void) =>
    start(async () => {
      setError(null);
      setNotice(null);
      const res = await fn();
      if (!res.ok) return setError(res.error);
      setNotice(res.message ?? null);
      onOk?.();
      router.refresh();
    });
  return { error, notice, pending, submit };
}

export function CostForm({ brandId, sku, initial }: { brandId: string; sku: string; initial: { unitCost: number; packagingCost: number; otherCost: number } | null }) {
  const { error, notice, pending, submit } = useSubmit();
  const [v, setV] = useState({
    unit_cost: initial ? String(initial.unitCost) : "",
    packaging_cost: initial ? String(initial.packagingCost) : "0",
    other_cost: initial ? String(initial.otherCost) : "0",
  });
  const field = (k: keyof typeof v, label: string, hint: string) => (
    <Field label={label} htmlFor={`cost-${k}`} hint={hint} required={k === "unit_cost"}>
      <Input id={`cost-${k}`} type="number" min={0} step="0.01" inputMode="decimal" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
    </Field>
  );
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit(() => saveCostsAction({ brand_id: brandId, sku, ...v }));
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        {field("unit_cost", "Unit cost (₹)", "What one unit costs the brand, excluding GST.")}
        {field("packaging_cost", "Packaging (₹)", "Box, tape, labels per order.")}
        {field("other_cost", "Other (₹)", "E.g. ads or returns allowance per unit.")}
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <Button type="submit" disabled={pending || v.unit_cost.trim() === ""}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />} Save costs
      </Button>
    </form>
  );
}

const EMPTY = { marketplace: "amazon", competitor: "", product: "", price: "", url: "", observed_on: "" };

export function CompetitorForm({ brandId, sku }: { brandId: string; sku: string }) {
  const { error, notice, pending, submit } = useSubmit();
  const [v, setV] = useState(EMPTY);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit(() => addCompetitorAction({ brand_id: brandId, sku, ...v }), () => setV({ ...EMPTY, marketplace: v.marketplace }));
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Marketplace" htmlFor="cp-m" required>
          <Select id="cp-m" value={v.marketplace} onChange={set("marketplace")}>
            {COMPETITOR_MARKETPLACES.map((m) => (
              <option key={m} value={m}>
                {COMPETITOR_MARKETPLACE_LABELS[m]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Competitor" htmlFor="cp-c" required>
          <Input id="cp-c" value={v.competitor} onChange={set("competitor")} placeholder="Brand or seller" maxLength={120} />
        </Field>
        <Field label="Price (₹)" htmlFor="cp-p" hint="The selling price shoppers see, including GST." required>
          <Input id="cp-p" type="number" min={1} step="0.01" inputMode="decimal" value={v.price} onChange={set("price")} />
        </Field>
        <Field label="Their product" htmlFor="cp-t">
          <Input id="cp-t" value={v.product} onChange={set("product")} maxLength={300} />
        </Field>
        <Field label="Link" htmlFor="cp-u">
          <Input id="cp-u" type="url" value={v.url} onChange={set("url")} placeholder="https://" />
        </Field>
        <Field label="Seen on" htmlFor="cp-d" hint="Leave empty for today.">
          <Input id="cp-d" type="date" value={v.observed_on} onChange={set("observed_on")} />
        </Field>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <Button type="submit" disabled={pending || !v.competitor.trim() || !v.price}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />} Add competitor price
      </Button>
    </form>
  );
}

export function DeleteCompetitorButton({ id }: { id: string }) {
  const { error, pending, submit } = useSubmit();
  return (
    <span className="inline-flex items-center gap-2">
      <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => submit(() => deleteCompetitorAction(id))} aria-label="Remove this competitor price">
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Trash2 className="size-4" aria-hidden />}
      </Button>
      {error ? <span className="text-xs text-red-600">{error}</span> : null}
    </span>
  );
}
