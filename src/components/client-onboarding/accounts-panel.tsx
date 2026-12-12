"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Save, ShieldCheck, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { deleteMarketplaceAccountAction, saveMarketplaceAccountAction } from "@/lib/actions/client-onboarding";
import {
  ACCOUNT_STATUS_LABELS,
  ACCOUNT_STATUSES,
  MARKETPLACE_LABELS,
  ONBOARDING_MARKETPLACES,
  TEAM_ACCESS,
  TEAM_ACCESS_LABELS,
  type AccountStatus,
  type MarketplaceAccount,
  type OnboardingMarketplace,
  type TeamAccess,
} from "@/lib/domain/client-onboarding";

const STATUS_TONE: Record<AccountStatus, BadgeTone> = { live: "green", registered: "blue", applied: "amber", not_started: "neutral" };
const ACCESS_TONE: Record<TeamAccess, BadgeTone> = { granted: "green", requested: "amber", none: "neutral" };

type Draft = {
  marketplace: OnboardingMarketplace;
  status: AccountStatus;
  seller_id: string;
  store_name: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  team_access: TeamAccess;
  notes: string;
};

const blank = (marketplace: OnboardingMarketplace): Draft => ({
  marketplace,
  status: "not_started",
  seller_id: "",
  store_name: "",
  contact_name: "",
  contact_email: "",
  contact_phone: "",
  team_access: "none",
  notes: "",
});

const fromAccount = (a: MarketplaceAccount): Draft => ({
  marketplace: a.marketplace,
  status: a.status,
  seller_id: a.seller_id ?? "",
  store_name: a.store_name ?? "",
  contact_name: a.contact_name ?? "",
  contact_email: a.contact_email ?? "",
  contact_phone: a.contact_phone ?? "",
  team_access: a.team_access,
  notes: a.notes ?? "",
});

/** Marketplace accounts: IDs, status, who manages each one and whether ElevanX has user access. Never passwords. */
export function AccountsPanel({
  brandId,
  accounts,
  targets,
  canWrite,
}: {
  brandId: string;
  accounts: MarketplaceAccount[];
  targets: OnboardingMarketplace[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const byMarket = new Map(accounts.map((a) => [a.marketplace, a]));
  const firstMissing = targets.find((m) => !byMarket.has(m)) ?? targets[0] ?? "amazon";
  const [draft, setDraft] = useState<Draft>(() => (byMarket.get(firstMissing) ? fromAccount(byMarket.get(firstMissing)!) : blank(firstMissing)));
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[] | undefined>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [removing, setRemoving] = useState<string | null>(null);

  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const pickMarketplace = (m: OnboardingMarketplace) => {
    const existing = byMarket.get(m);
    setDraft(existing ? fromAccount(existing) : blank(m));
    setFieldErrors({});
    setError(null);
    setNotice(null);
  };

  const save = () =>
    start(async () => {
      setError(null);
      setNotice(null);
      setFieldErrors({});
      const res = await saveMarketplaceAccountAction({ brand_id: brandId, ...draft });
      if (!res.ok) {
        setError(res.error);
        setFieldErrors(res.fieldErrors ?? {});
        return;
      }
      setNotice(res.message ?? "Saved.");
      router.refresh();
    });

  const remove = (id: string) =>
    start(async () => {
      const res = await deleteMarketplaceAccountAction(id);
      setRemoving(null);
      if (!res.ok) return setError(res.error);
      router.refresh();
    });

  const options = [...targets, ...ONBOARDING_MARKETPLACES.filter((m) => !targets.includes(m))];
  const needsId = draft.status === "live" || draft.status === "registered";
  const err = (k: string) => fieldErrors[k];

  return (
    <div className="space-y-6">
      {accounts.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="py-2 pr-3 font-medium">Marketplace</th>
                <th scope="col" className="py-2 pr-3 font-medium">Status</th>
                <th scope="col" className="py-2 pr-3 font-medium">Seller / store ID</th>
                <th scope="col" className="py-2 pr-3 font-medium">Managed by</th>
                <th scope="col" className="py-2 pr-3 font-medium">ElevanX access</th>
                {canWrite ? <th scope="col" className="py-2 font-medium"><span className="sr-only">Actions</span></th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {accounts.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 pr-3 font-medium text-navy-900">
                    {MARKETPLACE_LABELS[a.marketplace]}
                    {a.store_name ? <span className="block text-xs font-normal text-muted">{a.store_name}</span> : null}
                  </td>
                  <td className="py-2.5 pr-3">
                    <Badge tone={STATUS_TONE[a.status]}>{ACCOUNT_STATUS_LABELS[a.status]}</Badge>
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-xs">{a.seller_id ?? <span className="font-sans text-muted">Not added</span>}</td>
                  <td className="py-2.5 pr-3 text-muted">
                    {a.contact_name ?? "Not added"}
                    {a.contact_email || a.contact_phone ? <span className="block text-xs">{[a.contact_email, a.contact_phone].filter(Boolean).join(" · ")}</span> : null}
                  </td>
                  <td className="py-2.5 pr-3">
                    <Badge tone={ACCESS_TONE[a.team_access]}>{TEAM_ACCESS_LABELS[a.team_access]}</Badge>
                  </td>
                  {canWrite ? (
                    <td className="whitespace-nowrap py-2.5 text-right">
                      {removing === a.id ? (
                        <span className="inline-flex items-center gap-2 text-xs">
                          <button type="button" onClick={() => remove(a.id)} disabled={pending} className="font-semibold text-red-700 hover:text-red-800">
                            Yes, remove
                          </button>
                          <button type="button" onClick={() => setRemoving(null)} className="text-muted hover:text-navy-900">
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-3">
                          <button type="button" onClick={() => pickMarketplace(a.marketplace)} className="inline-flex items-center gap-1 text-xs text-brand-600 hover:text-brand-700">
                            <Pencil className="size-3.5" aria-hidden /> Edit
                          </button>
                          <button type="button" onClick={() => setRemoving(a.id)} className="inline-flex items-center gap-1 text-xs text-muted hover:text-red-700" aria-label={`Remove ${MARKETPLACE_LABELS[a.marketplace]}`}>
                            <Trash2 className="size-3.5" aria-hidden />
                          </button>
                        </span>
                      )}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted">No marketplace accounts added yet.</p>
      )}

      {canWrite ? (
        <div className="space-y-4 rounded-2xl border border-line bg-canvas/50 p-4">
          <p className="flex items-start gap-2 text-sm text-navy-800">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-green-600" aria-hidden />
            <span>
              Only IDs and contacts go here, never passwords or OTPs. For access, ask the brand to add the ElevanX team as a user from the account&apos;s user permissions
              settings, then mark it below.
            </span>
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Marketplace" htmlFor="acc-market">
              <Select id="acc-market" value={draft.marketplace} onChange={(e) => pickMarketplace(e.target.value as OnboardingMarketplace)}>
                {options.map((m) => (
                  <option key={m} value={m}>
                    {MARKETPLACE_LABELS[m]}
                    {byMarket.has(m) ? " (added)" : targets.includes(m) ? " (target)" : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Account status" htmlFor="acc-status" error={err("status")}>
              <Select id="acc-status" value={draft.status} onChange={set("status")}>
                {ACCOUNT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {ACCOUNT_STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={draft.marketplace === "own_website" ? "Store address or platform ID" : "Seller ID / merchant token"}
              htmlFor="acc-id"
              hint={needsId ? "From the account's settings page, e.g. Amazon Merchant Token or Flipkart Seller ID." : "Add it once the account is registered."}
              error={err("seller_id")}
            >
              <Input id="acc-id" maxLength={120} value={draft.seller_id} onChange={set("seller_id")} invalid={Boolean(err("seller_id"))} autoComplete="off" />
            </Field>
            <Field label="Store or display name (optional)" htmlFor="acc-store" error={err("store_name")}>
              <Input id="acc-store" maxLength={120} value={draft.store_name} onChange={set("store_name")} />
            </Field>
            <Field label="Who manages it at the brand" htmlFor="acc-cname" error={err("contact_name")}>
              <Input id="acc-cname" maxLength={120} value={draft.contact_name} onChange={set("contact_name")} />
            </Field>
            <Field label="Their email" htmlFor="acc-cemail" error={err("contact_email")}>
              <Input id="acc-cemail" type="email" maxLength={254} value={draft.contact_email} onChange={set("contact_email")} invalid={Boolean(err("contact_email"))} />
            </Field>
            <Field label="Their phone" htmlFor="acc-cphone" error={err("contact_phone")}>
              <Input id="acc-cphone" maxLength={30} value={draft.contact_phone} onChange={set("contact_phone")} invalid={Boolean(err("contact_phone"))} />
            </Field>
            <Field label="ElevanX team access" htmlFor="acc-access" error={err("team_access")}>
              <Select id="acc-access" value={draft.team_access} onChange={set("team_access")}>
                {TEAM_ACCESS.map((s) => (
                  <option key={s} value={s}>
                    {TEAM_ACCESS_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Notes (optional)" htmlFor="acc-notes" className="sm:col-span-2" error={err("notes")}>
              <Input id="acc-notes" maxLength={500} value={draft.notes} onChange={set("notes")} invalid={Boolean(err("notes"))} autoComplete="off" />
            </Field>
          </div>
          {error ? <Alert tone="error">{error}</Alert> : null}
          {notice ? <Alert tone="success">{notice}</Alert> : null}
          <Button type="button" onClick={save} disabled={pending}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />}
            {byMarket.has(draft.marketplace) ? `Update ${MARKETPLACE_LABELS[draft.marketplace]}` : `Add ${MARKETPLACE_LABELS[draft.marketplace]}`}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
