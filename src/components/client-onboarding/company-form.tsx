"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Save, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { saveOnboardingProfileAction } from "@/lib/actions/client-onboarding";
import {
  BUSINESS_TYPE_LABELS,
  BUSINESS_TYPES,
  FULFILMENT_LABELS,
  FULFILMENT_OPTIONS,
  MARKETPLACE_LABELS,
  TRADEMARK_LABELS,
  TRADEMARK_STATUSES,
  type OnboardingContact,
  type OnboardingMarketplace,
  type OnboardingProfile,
} from "@/lib/domain/client-onboarding";

const GROUPS: { title: string; items: OnboardingMarketplace[] }[] = [
  { title: "Marketplaces", items: ["amazon", "flipkart", "meesho", "jiomart", "tata_cliq"] },
  { title: "Fashion, beauty and kids", items: ["myntra", "ajio", "nykaa", "firstcry"] },
  { title: "Quick commerce and grocery", items: ["blinkit", "zepto", "swiggy_instamart", "bigbasket"] },
  { title: "Other", items: ["own_website", "other"] },
];

type ContactDraft = { role: string; name: string; email: string; phone: string };
const toDraft = (c: OnboardingContact): ContactDraft => ({ role: c.role, name: c.name, email: c.email ?? "", phone: c.phone ?? "" });

/** Company and brand details, the marketplaces to sell on, and extra contacts. */
export function CompanyForm({ brandId, profile, targets }: { brandId: string; profile: OnboardingProfile; targets: OnboardingMarketplace[] }) {
  const router = useRouter();
  const [values, setValues] = useState({
    legal_name: profile.legal_name ?? "",
    business_type: profile.business_type ?? "",
    gstin: profile.gstin ?? "",
    registered_address: profile.registered_address ?? "",
    trademark_status: profile.trademark_status ?? "",
    trademark_number: profile.trademark_number ?? "",
    brand_story: profile.brand_story ?? "",
    target_customer: profile.target_customer ?? "",
    usp: profile.usp ?? "",
    fulfilment: profile.fulfilment ?? "",
    warehouse_city: profile.warehouse_city ?? "",
  });
  const [marketplaces, setMarketplaces] = useState<OnboardingMarketplace[]>(targets);
  const [contacts, setContacts] = useState<ContactDraft[]>(profile.contacts.map(toDraft));
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[] | undefined>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof values) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [k]: e.target.value }));
  const toggle = (m: OnboardingMarketplace) => setMarketplaces((cur) => (cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m]));
  const setContact = (i: number, k: keyof ContactDraft) => (e: { target: { value: string } }) =>
    setContacts((cur) => cur.map((c, j) => (j === i ? { ...c, [k]: e.target.value } : c)));

  const save = () =>
    start(async () => {
      setError(null);
      setNotice(null);
      setFieldErrors({});
      const res = await saveOnboardingProfileAction({ brand_id: brandId, ...values, target_marketplaces: marketplaces, contacts });
      if (!res.ok) {
        setError(res.error);
        setFieldErrors(res.fieldErrors ?? {});
        return;
      }
      setNotice(res.message ?? "Saved.");
      router.refresh();
    });

  const err = (k: string) => fieldErrors[k];

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Registered company name" htmlFor="co-legal" hint="As on the GST certificate, e.g. Steelnest Homeware Pvt Ltd" error={err("legal_name")}>
          <Input id="co-legal" maxLength={200} value={values.legal_name} onChange={set("legal_name")} invalid={Boolean(err("legal_name"))} />
        </Field>
        <Field label="Type of business" htmlFor="co-type" error={err("business_type")}>
          <Select id="co-type" value={values.business_type} onChange={set("business_type")}>
            <option value="">Choose…</option>
            {BUSINESS_TYPES.map((t) => (
              <option key={t} value={t}>
                {BUSINESS_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="GST number (GSTIN)" htmlFor="co-gstin" hint="15 characters. Needed to register on every marketplace." error={err("gstin")}>
          <Input id="co-gstin" maxLength={20} value={values.gstin} onChange={set("gstin")} invalid={Boolean(err("gstin"))} className="uppercase" />
        </Field>
        <Field label="Trademark" htmlFor="co-tm" hint="A registered or applied trademark unlocks Amazon Brand Registry and Flipkart Brand approval." error={err("trademark_status")}>
          <Select id="co-tm" value={values.trademark_status} onChange={set("trademark_status")}>
            <option value="">Choose…</option>
            {TRADEMARK_STATUSES.map((t) => (
              <option key={t} value={t}>
                {TRADEMARK_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Trademark or application number (optional)" htmlFor="co-tmno" error={err("trademark_number")}>
          <Input id="co-tmno" maxLength={40} value={values.trademark_number} onChange={set("trademark_number")} />
        </Field>
        <Field label="Registered address" htmlFor="co-address" error={err("registered_address")}>
          <Input id="co-address" maxLength={500} value={values.registered_address} onChange={set("registered_address")} invalid={Boolean(err("registered_address"))} />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Brand story" htmlFor="co-story" className="sm:col-span-2" hint="Three or four sentences: who started it, what they make, why." error={err("brand_story")}>
          <Textarea id="co-story" rows={3} maxLength={2000} value={values.brand_story} onChange={set("brand_story")} invalid={Boolean(err("brand_story"))} />
        </Field>
        <Field label="Target customer" htmlFor="co-customer" hint="e.g. working families in metro cities, 25–45" error={err("target_customer")}>
          <Textarea id="co-customer" rows={2} maxLength={500} value={values.target_customer} onChange={set("target_customer")} invalid={Boolean(err("target_customer"))} />
        </Field>
        <Field label="What makes the products different" htmlFor="co-usp" hint="Materials, certifications, design, price…" error={err("usp")}>
          <Textarea id="co-usp" rows={2} maxLength={500} value={values.usp} onChange={set("usp")} invalid={Boolean(err("usp"))} />
        </Field>
        <Field label="How orders are shipped" htmlFor="co-fulfil" error={err("fulfilment")}>
          <Select id="co-fulfil" value={values.fulfilment} onChange={set("fulfilment")}>
            <option value="">Choose…</option>
            {FULFILMENT_OPTIONS.map((t) => (
              <option key={t} value={t}>
                {FULFILMENT_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Warehouse city" htmlFor="co-city" error={err("warehouse_city")}>
          <Input id="co-city" maxLength={120} value={values.warehouse_city} onChange={set("warehouse_city")} />
        </Field>
      </div>

      <fieldset>
        <legend className="text-sm font-semibold text-navy-800">Where the brand sells or wants to sell</legend>
        <p className="text-xs text-muted">Shared with the Market Research agent, so you only pick them once.</p>
        <div className="mt-2 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {GROUPS.map((g) => (
            <div key={g.title}>
              <p className="text-xs font-medium uppercase tracking-wide text-muted">{g.title}</p>
              <div className="mt-1 space-y-1">
                {g.items.map((m) => (
                  <label key={m} className="flex items-center gap-2 text-sm text-navy-800">
                    <input type="checkbox" className="size-4 accent-brand-600" checked={marketplaces.includes(m)} onChange={() => toggle(m)} />
                    {MARKETPLACE_LABELS[m]}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
        {err("target_marketplaces") ? <p className="mt-1 text-xs text-red-600">{err("target_marketplaces")?.[0]}</p> : null}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-navy-800">Other people at the brand (optional)</legend>
        <p className="text-xs text-muted">The main contact is on the brand profile. Add accounts, catalogue or warehouse contacts here.</p>
        {contacts.map((c, i) => (
          <div key={i} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]">
            <Input aria-label="Role" placeholder="Role, e.g. Accounts" maxLength={60} value={c.role} onChange={setContact(i, "role")} />
            <Input aria-label="Name" placeholder="Name" maxLength={120} value={c.name} onChange={setContact(i, "name")} />
            <Input aria-label="Email" placeholder="Email" type="email" maxLength={254} value={c.email} onChange={setContact(i, "email")} />
            <Input aria-label="Phone" placeholder="Phone" maxLength={30} value={c.phone} onChange={setContact(i, "phone")} />
            <Button type="button" variant="ghost" size="sm" onClick={() => setContacts((cur) => cur.filter((_, j) => j !== i))} aria-label="Remove contact">
              <X className="size-4" aria-hidden />
            </Button>
          </div>
        ))}
        {err("contacts") ? <p className="text-xs text-red-600">{err("contacts")?.[0]}</p> : null}
        {contacts.length < 6 ? (
          <Button type="button" variant="secondary" size="sm" onClick={() => setContacts((cur) => [...cur, { role: "", name: "", email: "", phone: "" }])}>
            <Plus className="size-4" aria-hidden /> Add a contact
          </Button>
        ) : null}
      </fieldset>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <Button type="button" onClick={save} disabled={pending}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />} Save details
      </Button>
    </div>
  );
}
