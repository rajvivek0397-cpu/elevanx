"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { resetPricingSettingsAction, savePricingSettingsAction } from "@/lib/actions/pricing";
import {
  MARKETPLACE_LABELS,
  MARKETPLACES,
  ZONE_LABELS,
  ZONES,
  type Marketplace,
  type MarketplaceFees,
  type PricingSettings,
} from "@/lib/domain/pricing";

const small = "h-9 w-28! text-right tabular-nums";
const toNum = (v: string) => (v.trim() === "" ? 0 : Number(v));

function NumberInput({ id, value, onChange, disabled, suffix }: { id: string; value: number; onChange: (n: number) => void; disabled: boolean; suffix?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Input id={id} type="number" min={0} step="0.01" inputMode="decimal" className={small} value={Number.isFinite(value) ? value : ""} onChange={(e) => onChange(toNum(e.target.value))} disabled={disabled} />
      {suffix ? <span className="text-xs text-muted">{suffix}</span> : null}
    </span>
  );
}

function MarketplaceCard({ m, fees, onChange, disabled }: { m: Marketplace; fees: MarketplaceFees; onChange: (f: MarketplaceFees) => void; disabled: boolean }) {
  const set = <K extends keyof MarketplaceFees>(k: K, v: MarketplaceFees[K]) => onChange({ ...fees, [k]: v });
  const id = (s: string) => `${m}-${s}`;
  return (
    <Card>
      <CardHeader
        title={`${MARKETPLACE_LABELS[m]} fees`}
        description={m === "amazon" ? "Referral fee, closing fee and weight handling (Easy Ship)." : "Commission, fixed fee, collection fee and shipping."}
        action={fees.checked ? <Badge tone="green">Checked {fees.checkedOn ?? ""}</Badge> : <Badge tone="amber">Assumed rates</Badge>}
      />
      <CardBody className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Commission-free up to (₹)" htmlFor={id("free")} hint="0% commission at or below this price. 0 = never free.">
            <NumberInput id={id("free")} value={fees.commissionFreeUpTo} onChange={(n) => set("commissionFreeUpTo", n)} disabled={disabled} />
          </Field>
          <Field label="Commission above that" htmlFor={id("pct")} hint="% of the whole selling price.">
            <NumberInput id={id("pct")} value={fees.defaultCommissionPct} onChange={(n) => set("defaultCommissionPct", n)} disabled={disabled} suffix="%" />
          </Field>
          <Field label="Collection fee" htmlFor={id("coll")} hint="% of the selling price (0 if none).">
            <NumberInput id={id("coll")} value={fees.collectionPct} onChange={(n) => set("collectionPct", n)} disabled={disabled} suffix="%" />
          </Field>
        </div>

        <div>
          <p className="text-sm font-semibold text-navy-800">Commission by category</p>
          <p className="mb-2 text-xs text-muted">If a SKU&apos;s category contains the word, this rate replaces the one above. First match wins.</p>
          <div className="space-y-2">
            {fees.categoryRates.map((c, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label="Category word"
                  className="h-9 w-48!"
                  value={c.keyword}
                  placeholder="e.g. kitchen"
                  onChange={(e) => set("categoryRates", fees.categoryRates.map((x, j) => (j === i ? { ...x, keyword: e.target.value } : x)))}
                  disabled={disabled}
                />
                <NumberInput id={id(`cat-${i}`)} value={c.pct} onChange={(n) => set("categoryRates", fees.categoryRates.map((x, j) => (j === i ? { ...x, pct: n } : x)))} disabled={disabled} suffix="%" />
                <Button type="button" variant="ghost" size="sm" onClick={() => set("categoryRates", fees.categoryRates.filter((_, j) => j !== i))} disabled={disabled} aria-label="Remove category rate">
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" onClick={() => set("categoryRates", [...fees.categoryRates, { keyword: "", pct: fees.defaultCommissionPct }])} disabled={disabled}>
              <Plus className="size-4" aria-hidden /> Add category rate
            </Button>
          </div>
        </div>

        <div>
          <p className="text-sm font-semibold text-navy-800">{m === "amazon" ? "Closing fee" : "Fixed fee"} per order, by selling price</p>
          <div className="mt-2 space-y-2">
            {fees.fixedFees.map((s, i) => {
              const last = i === fees.fixedFees.length - 1;
              return (
                <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="w-24 text-muted">{last ? "Above that" : "Up to ₹"}</span>
                  {last ? <span className="w-28" /> : <NumberInput id={id(`slab-${i}`)} value={s.upTo ?? 0} onChange={(n) => set("fixedFees", fees.fixedFees.map((x, j) => (j === i ? { ...x, upTo: n } : x)))} disabled={disabled} />}
                  <span className="text-muted">fee ₹</span>
                  <NumberInput id={id(`fee-${i}`)} value={s.fee} onChange={(n) => set("fixedFees", fees.fixedFees.map((x, j) => (j === i ? { ...x, fee: n } : x)))} disabled={disabled} />
                  {!last && fees.fixedFees.length > 1 ? (
                    <Button type="button" variant="ghost" size="sm" onClick={() => set("fixedFees", fees.fixedFees.filter((_, j) => j !== i))} disabled={disabled} aria-label="Remove slab">
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  ) : null}
                </div>
              );
            })}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={disabled}
              onClick={() => {
                const prev = fees.fixedFees.length > 1 ? (fees.fixedFees[fees.fixedFees.length - 2].upTo ?? 0) : 0;
                const rest = fees.fixedFees.slice(0, -1);
                set("fixedFees", [...rest, { upTo: prev + 500, fee: fees.fixedFees[fees.fixedFees.length - 1].fee }, fees.fixedFees[fees.fixedFees.length - 1]]);
              }}
            >
              <Plus className="size-4" aria-hidden /> Add price slab
            </Button>
          </div>
        </div>

        <div>
          <p className="text-sm font-semibold text-navy-800">Shipping fee per order</p>
          <p className="mb-2 text-xs text-muted">Charged on the higher of actual and volumetric weight (L × W × H in cm ÷ 5000).</p>
          <div className="overflow-x-auto">
            <table className="text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="pb-2 pr-4 text-left font-medium">Zone</th>
                  <th className="pb-2 pr-4 text-left font-medium">First 500 g (₹)</th>
                  <th className="pb-2 text-left font-medium">Each extra 500 g (₹)</th>
                </tr>
              </thead>
              <tbody>
                {ZONES.map((z) => (
                  <tr key={z}>
                    <td className="py-1 pr-4">{ZONE_LABELS[z]}</td>
                    <td className="py-1 pr-4">
                      <NumberInput id={id(`${z}-1`)} value={fees.shipping[z].first500} onChange={(n) => set("shipping", { ...fees.shipping, [z]: { ...fees.shipping[z], first500: n } })} disabled={disabled} />
                    </td>
                    <td className="py-1">
                      <NumberInput id={id(`${z}-2`)} value={fees.shipping[z].extra500} onChange={(n) => set("shipping", { ...fees.shipping, [z]: { ...fees.shipping[z], extra500: n } })} disabled={disabled} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <label className="flex items-start gap-2 rounded-xl border border-line bg-canvas/60 p-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-brand-600"
            checked={fees.checked}
            disabled={disabled}
            onChange={(e) => onChange({ ...fees, checked: e.target.checked, checkedOn: e.target.checked ? new Date().toISOString().slice(0, 10) : null })}
          />
          <span>
            <strong>I have checked these {MARKETPLACE_LABELS[m]} rates against the brand&apos;s own seller account.</strong>
            <span className="block text-xs text-muted">Until this is ticked, every margin using these fees is labelled &ldquo;assumed rates&rdquo;.</span>
          </span>
        </label>
      </CardBody>
    </Card>
  );
}

export function FeeTablesForm({ initial, saved, canWrite }: { initial: PricingSettings; saved: boolean; canWrite: boolean }) {
  const router = useRouter();
  const [s, setS] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const disabled = !canWrite || pending;

  const save = () =>
    start(async () => {
      setError(null);
      setNotice(null);
      const res = await savePricingSettingsAction(s);
      if (res.ok) {
        setNotice(res.message ?? "Saved.");
        router.refresh();
      } else setError(res.error);
    });
  const reset = () =>
    start(async () => {
      setError(null);
      setNotice(null);
      const res = await resetPricingSettingsAction();
      if (res.ok) {
        setNotice(res.message ?? "Reset.");
        // The form holds its own copy of the rates: reload to show the defaults.
        window.location.reload();
      } else setError(res.error);
    });

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="General" description="Used for every SKU and marketplace." />
        <CardBody className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Target margin" htmlFor="target" hint="Profit as % of the selling price that a recommended price must keep.">
            <NumberInput id="target" value={s.targetMarginPct} onChange={(n) => setS({ ...s, targetMarginPct: n })} disabled={disabled} suffix="%" />
          </Field>
          <Field label="Shipping zone for estimates" htmlFor="zone" hint="National is the most expensive, so the safest estimate.">
            <Select id="zone" value={s.zone} onChange={(e) => setS({ ...s, zone: e.target.value as PricingSettings["zone"] })} disabled={disabled}>
              {ZONES.map((z) => (
                <option key={z} value={z}>
                  {ZONE_LABELS[z]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="GST rate when the sheet has none" htmlFor="gst" hint="Prices in the sheet are taken as GST-inclusive.">
            <NumberInput id="gst" value={s.fallbackGstPct} onChange={(n) => setS({ ...s, fallbackGstPct: n })} disabled={disabled} suffix="%" />
          </Field>
          <Field label="GST on marketplace fees" htmlFor="feegst">
            <NumberInput id="feegst" value={s.feeGstPct} onChange={(n) => setS({ ...s, feeGstPct: n })} disabled={disabled} suffix="%" />
          </Field>
          <Field label="TCS and TDS withheld from payouts" htmlFor="tcs" hint="Claimable later, so they lower the payout, not the profit.">
            <span className="flex flex-wrap gap-3">
              <NumberInput id="tcs" value={s.tcsPct} onChange={(n) => setS({ ...s, tcsPct: n })} disabled={disabled} suffix="% TCS" />
              <NumberInput id="tds" value={s.tdsPct} onChange={(n) => setS({ ...s, tdsPct: n })} disabled={disabled} suffix="% TDS" />
            </span>
          </Field>
          <label className="flex items-start gap-2 self-center text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={s.feeGstClaimable} disabled={disabled} onChange={(e) => setS({ ...s, feeGstClaimable: e.target.checked })} />
            <span>
              The brand is GST-registered and claims back the GST on fees
              <span className="block text-xs text-muted">Untick to count GST on fees as a cost.</span>
            </span>
          </label>
        </CardBody>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        {MARKETPLACES.map((m) => (
          <MarketplaceCard key={m} m={m} fees={s[m]} onChange={(f) => setS({ ...s, [m]: f })} disabled={disabled} />
        ))}
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      {canWrite ? (
        <div className="flex flex-wrap gap-3">
          <Button type="button" onClick={save} disabled={pending}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />} Save fee tables
          </Button>
          {saved ? (
            <Button type="button" variant="secondary" onClick={reset} disabled={pending}>
              <RotateCcw className="size-4" aria-hidden /> Go back to default rates
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted">Your role is read-only: ask a team member with edit access to change the fee tables.</p>
      )}
    </div>
  );
}
