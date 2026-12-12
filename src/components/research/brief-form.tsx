"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { saveResearchBriefAction } from "@/lib/actions/market-research";
import { RESEARCH_MARKETPLACE_LABELS, RESEARCH_MARKETPLACES, type ResearchBrief, type ResearchMarketplace } from "@/lib/domain/market-research";

const GROUPS: { title: string; items: ResearchMarketplace[] }[] = [
  { title: "Marketplaces", items: ["amazon", "flipkart", "meesho", "jiomart", "tata_cliq"] },
  { title: "Fashion, beauty and kids", items: ["myntra", "ajio", "nykaa", "firstcry"] },
  { title: "Quick commerce and grocery", items: ["blinkit", "zepto", "swiggy_instamart", "bigbasket"] },
  { title: "Other", items: ["own_website", "other"] },
];

/** The research brief: what to research and where. */
export function ResearchBriefForm({ brandId, category, brief }: { brandId: string; category: string; brief: ResearchBrief }) {
  const router = useRouter();
  const [marketplaces, setMarketplaces] = useState<ResearchMarketplace[]>(brief.target_marketplaces);
  const [values, setValues] = useState({
    focus: brief.focus ?? "",
    price_min: brief.price_min?.toString() ?? "",
    price_max: brief.price_max?.toString() ?? "",
    known_competitors: brief.known_competitors ?? "",
    notes: brief.notes ?? "",
  });
  const [web, setWeb] = useState(brief.web_research);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[] | undefined>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof values) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [k]: e.target.value }));
  const toggle = (m: ResearchMarketplace) => setMarketplaces((cur) => (cur.includes(m) ? cur.filter((x) => x !== m) : RESEARCH_MARKETPLACES.filter((x) => x === m || cur.includes(x))));

  const save = () =>
    start(async () => {
      setError(null);
      setNotice(null);
      setFieldErrors({});
      const res = await saveResearchBriefAction({ brand_id: brandId, target_marketplaces: marketplaces, web_research: web, ...values });
      if (!res.ok) {
        setError(res.error);
        setFieldErrors(res.fieldErrors ?? {});
        return;
      }
      setNotice(res.message ?? "Saved.");
      router.refresh();
    });

  return (
    <div className="space-y-5">
      <Field
        label="Product focus"
        htmlFor="rb-focus"
        hint={`The brand's category is ${category}. Narrow it down: e.g. "stainless steel lunch boxes and bottles for office-goers".`}
        error={fieldErrors.focus}
      >
        <Input id="rb-focus" maxLength={200} value={values.focus} onChange={set("focus")} invalid={Boolean(fieldErrors.focus)} />
      </Field>

      <fieldset>
        <legend className="text-sm font-semibold text-navy-800">Target marketplaces</legend>
        <div className="mt-2 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {GROUPS.map((g) => (
            <div key={g.title}>
              <p className="text-xs font-medium uppercase tracking-wide text-muted">{g.title}</p>
              <div className="mt-1 space-y-1">
                {g.items.map((m) => (
                  <label key={m} className="flex items-center gap-2 text-sm text-navy-800">
                    <input type="checkbox" className="size-4 accent-brand-600" checked={marketplaces.includes(m)} onChange={() => toggle(m)} />
                    {RESEARCH_MARKETPLACE_LABELS[m]}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
        {fieldErrors.target_marketplaces ? <p className="mt-1 text-xs text-red-600">{fieldErrors.target_marketplaces[0]}</p> : null}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Target price from (₹, optional)" htmlFor="rb-min" error={fieldErrors.price_min}>
          <Input id="rb-min" type="number" inputMode="decimal" min={0} value={values.price_min} onChange={set("price_min")} invalid={Boolean(fieldErrors.price_min)} />
        </Field>
        <Field label="Target price up to (₹, optional)" htmlFor="rb-max" error={fieldErrors.price_max}>
          <Input id="rb-max" type="number" inputMode="decimal" min={0} value={values.price_max} onChange={set("price_max")} invalid={Boolean(fieldErrors.price_max)} />
        </Field>
      </div>

      <Field label="Competitors you already know (optional)" htmlFor="rb-comp" hint="Brand names, separated by commas." error={fieldErrors.known_competitors}>
        <Input id="rb-comp" maxLength={500} value={values.known_competitors} onChange={set("known_competitors")} />
      </Field>

      <Field label="Anything else Claude should know (optional)" htmlFor="rb-notes" hint="Target shopper, USP, launch plans, cities..." error={fieldErrors.notes}>
        <Textarea id="rb-notes" rows={3} maxLength={1000} value={values.notes} onChange={set("notes")} />
      </Field>

      <label className="flex items-start gap-3 rounded-xl border border-line bg-canvas/60 p-4 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={web} onChange={(e) => setWeb(e.target.checked)} />
        <span>
          <span className="font-semibold text-navy-900">Let Claude research the web</span>
          <span className="block text-muted">
            Claude searches the web for this category on the marketplaces above and lists every page it used, with links. It takes a minute or two longer and uses more Claude
            credit. Turn it off to use only your uploaded files and ElevanX data.
          </span>
        </span>
      </label>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <Button type="button" onClick={save} disabled={pending}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />} Save brief
      </Button>
    </div>
  );
}
