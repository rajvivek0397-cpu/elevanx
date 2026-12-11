"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { deleteBrandAction } from "@/lib/actions/brands";

type Linked = { products: number; audits: number; tasks: number };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * Delete button plus a confirmation dialog. The dialog lists what will be
 * removed with the brand and asks for the brand's name when anything is linked.
 */
export function DeleteBrandButton({ brandId, brandName, linked }: { brandId: string; brandName: string; linked: Linked }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const titleId = useId();
  const inputId = useId();

  const hasLinked = linked.products + linked.audits + linked.tasks > 0;
  const confirmed = !hasLinked || typed.trim().toLowerCase() === brandName.trim().toLowerCase();

  const close = () => {
    if (pending) return;
    setOpen(false);
    setTyped("");
    setError(null);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <>
      <Button type="button" variant="danger" onClick={() => setOpen(true)}>
        <Trash2 className="size-4" aria-hidden /> Delete
      </Button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby={titleId}>
          <button type="button" className="absolute inset-0 bg-navy-950/60 backdrop-blur-sm" aria-label="Close" onClick={close} />
          <div className="relative w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
                <AlertTriangle className="size-5" aria-hidden />
              </span>
              <div className="min-w-0">
                <h2 id={titleId} className="text-lg font-semibold text-navy-900">
                  Delete {brandName}?
                </h2>
                <p className="mt-1 text-sm text-muted">This can&apos;t be undone.</p>
              </div>
            </div>

            {hasLinked ? (
              <div className="mt-4 space-y-3 text-sm">
                <p className="text-navy-800">These will be deleted with the brand:</p>
                <ul className="list-disc space-y-0.5 pl-5 text-navy-800">
                  {linked.products ? <li>{plural(linked.products, "product")}</li> : null}
                  {linked.audits ? <li>{plural(linked.audits, "audit")}</li> : null}
                  {linked.tasks ? <li>{plural(linked.tasks, "task")}</li> : null}
                </ul>
                <div>
                  <label htmlFor={inputId} className="mb-1.5 block font-medium text-navy-800">
                    Type <span className="font-semibold">{brandName}</span> to confirm
                  </label>
                  <Input id={inputId} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus />
                </div>
              </div>
            ) : (
              <p className="mt-4 text-sm text-navy-800">Nothing else is linked to this brand yet, so only the brand itself will be removed.</p>
            )}

            {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

            <div className="mt-6 flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={close} disabled={pending} autoFocus={!hasLinked}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={!confirmed || pending}
                onClick={() =>
                  start(async () => {
                    setError(null);
                    // On success the action redirects to the brand list.
                    const res = await deleteBrandAction(brandId);
                    if (res && !res.ok) setError(res.error);
                  })
                }
              >
                {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Trash2 className="size-4" aria-hidden />}
                Delete brand
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
