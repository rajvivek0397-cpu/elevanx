"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Loader2, Plus, Search } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { safeAction } from "@/components/ui/safe-action";
import { addSuggestionsAction, findBrandsAction } from "@/lib/actions/sales";
import type { SuggestedProspect } from "@/lib/validation/sales";

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};

/** Claude searches the web for brands that don't sell online; the team picks which to add. */
export function FindBrands({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [values, setValues] = useState({ category: "", region: "", count: "8", notes: "" });
  const [found, setFound] = useState<SuggestedProspect[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [searching, startSearch] = useTransition();
  const [adding, startAdd] = useTransition();
  const set = (k: keyof typeof values) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [k]: e.target.value }));

  const search = () =>
    startSearch(async () => {
      setError(null);
      setNotice(null);
      setFound(null);
      const res = await safeAction(() => findBrandsAction(values));
      if (!res.ok) return setError(res.error);
      const list = res.data?.prospects ?? [];
      setFound(list);
      setPicked(new Set(list.map((_, i) => i)));
      setNotice(res.message ?? null);
    });

  const add = () =>
    startAdd(async () => {
      if (!found) return;
      setError(null);
      const prospects = found.filter((_, i) => picked.has(i));
      const res = await safeAction(() => addSuggestionsAction({ prospects }));
      if (!res.ok) return setError(res.error);
      setNotice(res.message ?? "Added.");
      setFound(null);
      router.refresh();
    });

  const toggle = (i: number) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  if (!enabled) return <Alert>Claude is not set up yet. Add ANTHROPIC_API_KEY to the server settings to let Claude search the web for brands.</Alert>;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Claude searches public web pages for Indian brands in a category that don&apos;t seem to sell online yet, and lists the pages it used. Treat every result as an estimate: open
        the sources and check before you contact anyone. Nothing is scraped from marketplaces.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Product category" htmlFor="fb-cat" required hint='e.g. "handloom sarees", "steel kitchenware", "organic spices"'>
          <Input id="fb-cat" maxLength={120} value={values.category} onChange={set("category")} />
        </Field>
        <Field label="City or region (optional)" htmlFor="fb-region">
          <Input id="fb-region" maxLength={120} placeholder="e.g. Jaipur, Gujarat, South India" value={values.region} onChange={set("region")} />
        </Field>
        <Field label="How many brands" htmlFor="fb-count">
          <Select id="fb-count" value={values.count} onChange={set("count")}>
            {[5, 8, 10, 15].map((n) => (
              <option key={n} value={n}>
                Up to {n}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Anything else (optional)" htmlFor="fb-notes" hint="e.g. family-run manufacturers, exporters, brands with retail stores">
          <Input id="fb-notes" maxLength={500} value={values.notes} onChange={set("notes")} />
        </Field>
      </div>
      <Button type="button" onClick={search} disabled={searching || values.category.trim().length < 2}>
        {searching ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Search className="size-4" aria-hidden />}
        {searching ? "Claude is searching the web… (1 to 3 minutes)" : "Find brands"}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      {found?.length ? (
        <div className="space-y-3">
          <ul className="divide-y divide-line rounded-xl border border-line">
            {found.map((p, i) => (
              <li key={p.company_name} className="flex gap-3 p-4">
                <input
                  type="checkbox"
                  className="mt-1 size-4 accent-brand-600"
                  checked={picked.has(i)}
                  onChange={() => toggle(i)}
                  aria-label={`Add ${p.company_name}`}
                />
                <div className="min-w-0 space-y-1 text-sm">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-navy-900">{p.company_name}</span>
                    {p.city ? <span className="text-muted">{p.city}</span> : null}
                    <Badge tone="amber">Estimate</Badge>
                  </p>
                  {p.website_url ? (
                    <a href={p.website_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-brand-600 hover:text-brand-700">
                      {host(p.website_url)} <ExternalLink className="size-3" aria-hidden />
                    </a>
                  ) : (
                    <p className="text-muted">No website found</p>
                  )}
                  <p className="text-navy-800">{p.why}</p>
                  <p className="flex flex-wrap gap-x-3 text-xs text-muted">
                    Sources:
                    {p.source_urls.map((u) => (
                      <a key={u} href={u} target="_blank" rel="noreferrer noopener" className="underline hover:text-navy-900">
                        {host(u)}
                      </a>
                    ))}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          <Button type="button" onClick={add} disabled={adding || picked.size === 0}>
            {adding ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />} Add {picked.size} to the pipeline
          </Button>
        </div>
      ) : null}
    </div>
  );
}
