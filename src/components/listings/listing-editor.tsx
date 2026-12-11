"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, Plus, RotateCcw, Save, Sparkles, Trash2, Undo2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { generateListingsAction, saveListingAction, unapproveListingAction } from "@/lib/actions/listing-content";
import { BULLET_COUNT, LIMITS, MAX_APLUS_MODULES, checkListing, type ListingContent, type ProductFacts } from "@/lib/domain/listing-content";
import { cn } from "@/lib/cn";

function Counter({ value, max, bytes }: { value: string; max: number; bytes?: boolean }) {
  const n = bytes ? new TextEncoder().encode(value).length : value.length;
  return (
    <span className={cn("tabular-nums", n > max ? "font-semibold text-red-600" : "text-muted")}>
      {n}/{max}
      {bytes ? " bytes" : ""}
    </span>
  );
}

/** Review form for one SKU's listing: edit any field, save as draft, or approve. */
export function ListingEditor({
  listingId,
  initial,
  original,
  facts,
  approved,
  canWrite,
  nextHref,
}: {
  listingId: string;
  initial: ListingContent;
  original: ListingContent;
  facts: ProductFacts;
  approved: boolean;
  canWrite: boolean;
  nextHref: string | null;
}) {
  const router = useRouter();
  const [c, setC] = useState<ListingContent>(initial);
  const [busy, setBusy] = useState<"save" | "approve" | "unapprove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const warnings = useMemo(() => checkListing(c, facts), [c, facts]);
  const dirty = JSON.stringify(c) !== JSON.stringify(initial);
  const readOnly = !canWrite || approved;

  const set = <K extends keyof ListingContent>(key: K, value: ListingContent[K]) => setC((p) => ({ ...p, [key]: value }));
  const setBullet = (i: number, v: string) => set("bullets", c.bullets.map((b, j) => (j === i ? v : b)));
  const setModule = (i: number, key: "heading" | "copy" | "image_idea", v: string) =>
    set("aplus_brief", { ...c.aplus_brief, modules: c.aplus_brief.modules.map((m, j) => (j === i ? { ...m, [key]: v } : m)) });

  const save = async (approve: boolean) => {
    setBusy(approve ? "approve" : "save");
    setError(null);
    setMessage(null);
    const res = await saveListingAction({ id: listingId, content: c, approve });
    setBusy(null);
    if (!res.ok) return setError(res.error);
    if (approve && nextHref) return router.push(nextHref);
    setMessage(res.message ?? "Saved.");
    router.refresh();
  };

  const unapprove = async () => {
    setBusy("unapprove");
    setError(null);
    const res = await unapproveListingAction(listingId);
    setBusy(null);
    if (!res.ok) return setError(res.error);
    router.refresh();
  };

  const warningsFor = (field: string) => warnings.filter((w) => w.field === field);
  const fieldWarnings = (field: string) =>
    warningsFor(field).length ? (
      <ul className="mt-1 space-y-0.5">
        {warningsFor(field).map((w, i) => (
          <li key={i} className="flex items-start gap-1.5 text-xs text-amber-700">
            <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden /> {w.message}
          </li>
        ))}
      </ul>
    ) : null;

  return (
    <div className="space-y-6">
      {warningsFor("facts").length ? (
        <Alert tone="error">
          <p className="font-semibold">Check these before approving</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {warningsFor("facts").map((w, i) => (
              <li key={i}>{w.message}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <fieldset disabled={readOnly} className="space-y-5">
        <Field label="Amazon title" htmlFor="amazon_title" hint={<Counter value={c.amazon_title} max={LIMITS.title} />}>
          <Textarea id="amazon_title" rows={2} value={c.amazon_title} onChange={(e) => set("amazon_title", e.target.value)} />
        </Field>
        {fieldWarnings("amazon_title")}

        <Field label="Flipkart title" htmlFor="flipkart_title" hint={<Counter value={c.flipkart_title} max={LIMITS.title} />}>
          <Textarea id="flipkart_title" rows={2} value={c.flipkart_title} onChange={(e) => set("flipkart_title", e.target.value)} />
        </Field>
        {fieldWarnings("flipkart_title")}

        <div className="space-y-3">
          <p className="text-sm font-semibold text-navy-800">Bullet points (both marketplaces)</p>
          {Array.from({ length: BULLET_COUNT }, (_, i) => (
            <Field key={i} label={`Bullet ${i + 1}`} htmlFor={`bullet_${i}`} hint={<Counter value={c.bullets[i] ?? ""} max={LIMITS.bullet} />}>
              <Textarea id={`bullet_${i}`} rows={2} value={c.bullets[i] ?? ""} onChange={(e) => setBullet(i, e.target.value)} />
            </Field>
          ))}
          {fieldWarnings("bullets")}
        </div>

        <Field label="Description" htmlFor="description" hint={<Counter value={c.description} max={LIMITS.description} />}>
          <Textarea id="description" rows={8} value={c.description} onChange={(e) => set("description", e.target.value)} />
        </Field>
        {fieldWarnings("description")}

        <Field
          label="Backend keywords (Amazon search terms)"
          htmlFor="backend_keywords"
          hint={
            <>
              Separate with spaces, no commas. <Counter value={c.backend_keywords} max={LIMITS.backendKeywordBytes} bytes />
            </>
          }
        >
          <Textarea id="backend_keywords" rows={3} value={c.backend_keywords} onChange={(e) => set("backend_keywords", e.target.value)} />
        </Field>
        {fieldWarnings("backend_keywords")}

        <div className="space-y-3 rounded-2xl border border-line/80 p-4">
          <p className="text-sm font-semibold text-navy-800">A+ content brief (for the designer)</p>
          <Field label="Headline" htmlFor="aplus_headline">
            <Input id="aplus_headline" value={c.aplus_brief.headline} onChange={(e) => set("aplus_brief", { ...c.aplus_brief, headline: e.target.value })} />
          </Field>
          {c.aplus_brief.modules.map((m, i) => (
            <div key={i} className="space-y-2 rounded-xl bg-canvas/60 p-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Module {i + 1}</p>
                {!readOnly ? (
                  <button
                    type="button"
                    onClick={() => set("aplus_brief", { ...c.aplus_brief, modules: c.aplus_brief.modules.filter((_, j) => j !== i) })}
                    className="inline-flex items-center gap-1 text-xs text-muted hover:text-red-600"
                  >
                    <Trash2 className="size-3.5" aria-hidden /> Remove
                  </button>
                ) : null}
              </div>
              <Input aria-label={`Module ${i + 1} heading`} placeholder="Heading" value={m.heading} onChange={(e) => setModule(i, "heading", e.target.value)} />
              <Textarea aria-label={`Module ${i + 1} copy`} placeholder="Copy" rows={2} value={m.copy} onChange={(e) => setModule(i, "copy", e.target.value)} />
              <Input aria-label={`Module ${i + 1} image idea`} placeholder="Image idea" value={m.image_idea} onChange={(e) => setModule(i, "image_idea", e.target.value)} />
            </div>
          ))}
          {!readOnly && c.aplus_brief.modules.length < MAX_APLUS_MODULES ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => set("aplus_brief", { ...c.aplus_brief, modules: [...c.aplus_brief.modules, { heading: "", copy: "", image_idea: "" }] })}
            >
              <Plus className="size-4" aria-hidden /> Add module
            </Button>
          ) : null}
        </div>
      </fieldset>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}

      {canWrite ? (
        <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-white/95 p-3 shadow-lift backdrop-blur">
          {approved ? (
            <>
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700">
                <CheckCircle2 className="size-4" aria-hidden /> Approved
              </span>
              <Button type="button" variant="secondary" onClick={unapprove} disabled={busy !== null}>
                {busy === "unapprove" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Undo2 className="size-4" aria-hidden />} Move back to draft to edit
              </Button>
            </>
          ) : (
            <>
              <Button type="button" onClick={() => save(true)} disabled={busy !== null}>
                {busy === "approve" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <CheckCircle2 className="size-4" aria-hidden />}
                {nextHref ? "Approve and go to next" : "Approve"}
              </Button>
              <Button type="button" variant="secondary" onClick={() => save(false)} disabled={busy !== null || !dirty}>
                {busy === "save" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />} Save draft
              </Button>
              <Button type="button" variant="ghost" onClick={() => setC(original)} disabled={busy !== null || JSON.stringify(c) === JSON.stringify(original)}>
                <RotateCcw className="size-4" aria-hidden /> Back to AI version
              </Button>
              {warnings.length ? <span className="text-xs text-amber-700">{warnings.length} check{warnings.length === 1 ? "" : "s"} to look at</span> : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** Shown on a SKU with no content yet. */
export function WriteOneButton({ runId, itemId, disabled }: { runId: string; itemId: string; disabled?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <Button
        type="button"
        disabled={busy || disabled}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await generateListingsAction({ run_id: runId, item_ids: [itemId], rewrite: false });
          setBusy(false);
          if (!res.ok) return setError(res.error);
          router.refresh();
        }}
      >
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
        {busy ? "Writing…" : "Write this listing"}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}
