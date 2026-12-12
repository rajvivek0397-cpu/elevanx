"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { deleteBrandAction, previewBrandDeleteAction } from "@/lib/actions/brands";
import type { BrandDeletePreview } from "@/lib/services/brands";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Delete button plus a confirmation dialog. When the dialog opens it loads
 * what will be removed with the brand, and asks for the brand's name when
 * anything is linked. `compact` shows a small trash icon for table rows.
 */
export function DeleteBrandButton({ brandId, brandName, compact = false }: { brandId: string; brandName: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<BrandDeletePreview | null>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();
  const [pending, startDelete] = useTransition();
  const titleId = useId();
  const inputId = useId();

  const hasLinked = preview ? Object.values(preview).some((n) => n > 0) : false;
  const confirmed = preview !== null && (!hasLinked || typed.trim().toLowerCase() === brandName.trim().toLowerCase());

  const openDialog = () => {
    setOpen(true);
    setError(null);
    startLoading(async () => {
      const res = await previewBrandDeleteAction(brandId);
      if (res.ok && res.data) setPreview(res.data);
      else setError(res.ok ? "Could not check this brand." : res.error);
    });
  };

  const close = () => {
    if (pending) return;
    setOpen(false);
    setPreview(null);
    setTyped("");
    setError(null);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const items = preview
    ? [
        preview.products ? plural(preview.products, "product") : null,
        preview.audits ? plural(preview.audits, "audit") : null,
        preview.tasks ? plural(preview.tasks, "task") : null,
        preview.files ? plural(preview.files, "uploaded file") : null,
        preview.clientUsers ? `Client portal access for ${plural(preview.clientUsers, "person", "people")}` : null,
      ].filter((x): x is string => x !== null)
    : [];

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={openDialog}
          className="rounded-lg p-2 text-muted transition-colors hover:bg-red-50 hover:text-red-600"
          aria-label={`Delete ${brandName}`}
          title="Delete brand"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      ) : (
        <Button type="button" variant="danger" onClick={openDialog}>
          <Trash2 className="size-4" aria-hidden /> Delete
        </Button>
      )}

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 text-left" role="dialog" aria-modal="true" aria-labelledby={titleId}>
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

            {loading ? (
              <p className="mt-4 flex items-center gap-2 text-sm text-muted">
                <Loader2 className="size-4 animate-spin" aria-hidden /> Checking what&apos;s linked to this brand…
              </p>
            ) : preview && hasLinked ? (
              <div className="mt-4 space-y-3 text-sm">
                <p className="text-navy-800">Everything for this brand will be deleted with it, including:</p>
                <ul className="list-disc space-y-0.5 pl-5 text-navy-800">
                  {items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                  <li>All agent reports, uploads and settings for this brand</li>
                </ul>
                <div>
                  <label htmlFor={inputId} className="mb-1.5 block font-medium text-navy-800">
                    Type <span className="font-semibold">{brandName}</span> to confirm
                  </label>
                  <Input id={inputId} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus />
                </div>
              </div>
            ) : preview ? (
              <p className="mt-4 text-sm text-navy-800">
                This brand has no products, audits, tasks or files yet. The brand and any agent reports or settings for it will be removed.
              </p>
            ) : null}

            {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

            <div className="mt-6 flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={close} disabled={pending}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={!confirmed || pending || loading}
                onClick={() =>
                  startDelete(async () => {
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
