"use client";

import { useActionState, useState } from "react";
import type { ActionResult } from "@/lib/validation/shared";
import { Alert } from "@/components/ui/alert";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { requestAuditAction } from "@/lib/actions/audits";
import { AUDIT_TYPE_DESCRIPTIONS, AUDIT_TYPE_LABELS, AUDIT_TYPES } from "@/lib/validation/audit-report";
import { cn } from "@/lib/cn";
import {
  LAUNCH_MARKETPLACE_LABELS,
  LAUNCH_MARKETPLACES,
  LAUNCH_QUESTION_KEYS,
  LAUNCH_QUESTIONS,
  type LaunchMarketplace,
  type LaunchQuestionKey,
} from "@/lib/validation/launch-readiness";
import type { AuditType } from "@/lib/validation/audit-report";

type Answers = Partial<Record<LaunchQuestionKey, string>>;

type BrandOption = { id: string; name: string; website_url: string | null };

export function AuditRequestForm({ brands, defaultBrandId, engineReady }: { brands: BrandOption[]; defaultBrandId?: string; engineReady: boolean }) {
  const initial = brands.find((b) => b.id === defaultBrandId);
  const [brandId, setBrandId] = useState(initial?.id ?? "");
  const [url, setUrl] = useState(initial?.website_url ?? "");
  // Controlled, so the checklist survives a failed submit (React resets uncontrolled form fields).
  const [auditType, setAuditType] = useState<AuditType>(initial && !initial.website_url ? "launch" : "basic");
  const [answers, setAnswers] = useState<Answers>({});
  const [targets, setTargets] = useState<LaunchMarketplace[]>([]);
  const [notes, setNotes] = useState("");
  const [state, action] = useActionState(async (prev: ActionResult | null, formData: FormData) => {
    const res = await requestAuditAction(prev, formData);
    if (res.ok) {
      setBrandId("");
      setUrl("");
      setAnswers({});
      setTargets([]);
      setNotes("");
    }
    return res;
  }, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={action} className="space-y-4" noValidate>
      {state && !state.ok ? <Alert tone="error">{state.error}</Alert> : null}
      {state?.ok ? <Alert tone="success">{state.message}</Alert> : null}
      <Field label="Brand" htmlFor="audit-brand" error={fe?.brand_id} required>
        <Select
          id="audit-brand"
          name="brand_id"
          value={brandId}
          onChange={(e) => {
            setBrandId(e.target.value);
            const site = brands.find((b) => b.id === e.target.value)?.website_url ?? "";
            setUrl(site);
            if (!site) setAuditType("launch");
          }}
          required
          invalid={!!fe?.brand_id}
        >
          <option value="" disabled>
            Select a brand
          </option>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
      </Field>

      <fieldset className="space-y-2">
        <legend className="mb-1.5 block text-sm font-semibold text-navy-800">Audit type</legend>
        {AUDIT_TYPES.map((t) => (
          <label
            key={t}
            className={cn(
              "flex cursor-pointer gap-3 rounded-xl border border-line bg-white p-3 text-sm transition-colors has-[:checked]:border-brand-400 has-[:checked]:bg-brand-50/60",
            )}
          >
            <input type="radio" name="audit_type" value={t} checked={auditType === t} onChange={() => setAuditType(t)} className="mt-0.5 accent-brand-500" />
            <span>
              <span className="block font-semibold text-navy-900">{AUDIT_TYPE_LABELS[t]}</span>
              <span className="block text-xs text-muted">{AUDIT_TYPE_DESCRIPTIONS[t]}</span>
            </span>
          </label>
        ))}
        {fe?.audit_type ? <p className="text-xs text-red-600">{fe.audit_type[0]}</p> : null}
      </fieldset>
      {auditType === "launch" ? (
        <fieldset className="space-y-4 rounded-2xl border border-line bg-canvas/50 p-4">
          <legend className="px-1 text-sm font-semibold text-navy-800">Launch checklist</legend>
          {LAUNCH_QUESTION_KEYS.map((key) => (
            <Field key={key} label={LAUNCH_QUESTIONS[key].label} htmlFor={`launch-${key}`} error={fe?.[key]} required>
              <Select
                id={`launch-${key}`}
                name={key}
                value={answers[key] ?? ""}
                onChange={(e) => setAnswers((a) => ({ ...a, [key]: e.target.value }))}
                invalid={!!fe?.[key]}
              >
                <option value="" disabled>
                  Choose an answer
                </option>
                {LAUNCH_QUESTIONS[key].options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
          ))}
          <div>
            <p className="mb-1.5 text-sm font-semibold text-navy-800">Marketplaces the brand wants</p>
            <div className="flex flex-wrap gap-2">
              {LAUNCH_MARKETPLACES.map((m) => (
                <label
                  key={m}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-medium text-navy-800 has-[:checked]:border-brand-400 has-[:checked]:bg-brand-50"
                >
                  <input
                    type="checkbox"
                    name="target_marketplaces"
                    value={m}
                    checked={targets.includes(m)}
                    onChange={(e) => setTargets((t) => (e.target.checked ? [...t, m] : t.filter((x) => x !== m)))}
                    className="accent-brand-500"
                  />
                  {LAUNCH_MARKETPLACE_LABELS[m]}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted">Optional. Leave empty and the audit recommends where to start.</p>
          </div>
          <Field label="Notes for the audit" htmlFor="launch-notes" error={fe?.notes} hint="Optional: budget, timelines, anything the brand told you.">
            <Textarea id="launch-notes" name="notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
          </Field>
          <p className="text-xs text-muted">The audit also uses the brand&apos;s latest Product Intelligence analysis and any SKU costs from Pricing Intelligence.</p>
        </fieldset>
      ) : (
        <>
          <Field label="Website URL" htmlFor="audit-url" error={fe?.website_url} hint="Filled from the brand profile. You can change it for this audit." required>
            <Input id="audit-url" name="website_url" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" required invalid={!!fe?.website_url} />
          </Field>
          <p className="text-xs text-muted">
            Any Amazon and Flipkart reports uploaded for the brand in{" "}
            <a href={brandId ? `/audits/marketplace/${brandId}` : "/audits/marketplace"} className="font-medium text-brand-600 hover:text-brand-700">
              Marketplace reports
            </a>{" "}
            are used too, for lost sales in rupees.
          </p>
        </>
      )}
      <SubmitButton className="w-full" pendingText={engineReady ? "Starting…" : "Queuing…"}>
        {engineReady ? "Run audit" : "Queue audit"}
      </SubmitButton>
    </form>
  );
}
