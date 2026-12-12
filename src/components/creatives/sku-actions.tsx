"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Download, Eye, Loader2, RotateCw, Sparkles, Star, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { safeAction } from "@/components/ui/safe-action";
import {
  deleteCreativeImageAction,
  importImageLinksAction,
  makeMainImageAction,
  reviewSkuImagesAction,
  setShotTypeAction,
  writeCreativeBriefAction,
} from "@/lib/actions/creative-intelligence";
import { SHOT_TYPE_LABELS, SHOT_TYPES, type ShotType } from "@/lib/domain/creative-intelligence";
import type { ActionResult } from "@/lib/validation/shared";

/** A button that runs one action and shows its result underneath. */
function ActionButton({
  run,
  icon,
  label,
  busy,
  variant = "primary",
}: {
  run: () => Promise<ActionResult<{ failed?: string[] } | undefined | { reused: boolean }>>;
  icon: ReactNode;
  label: string;
  busy: string;
  variant?: "primary" | "secondary";
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const go = () =>
    start(async () => {
      setError(null);
      setNotice(null);
      setFailed([]);
      const res = await safeAction(run);
      if (!res.ok) return setError(res.error);
      setNotice(res.message ?? "Done.");
      const data = res.data as { failed?: string[] } | undefined;
      if (data?.failed?.length) setFailed(data.failed);
      router.refresh();
    });
  return (
    <div className="space-y-2">
      <Button type="button" onClick={go} disabled={pending} variant={variant}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
        {pending ? busy : label}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {failed.length ? (
        <Alert tone="error">
          <p className="font-semibold">Some links couldn&apos;t be downloaded:</p>
          <ul className="list-disc pl-4 text-xs">
            {failed.slice(0, 8).map((f) => (
              <li key={f} className="break-all">
                {f}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}
    </div>
  );
}

export function ImportLinksButton({ brandId, sku, links }: { brandId: string; sku: string; links: number }) {
  return (
    <ActionButton
      run={() => importImageLinksAction({ brand_id: brandId, sku })}
      icon={<Download className="size-4" aria-hidden />}
      label={`Download the ${links} image link${links === 1 ? "" : "s"} from the SKU sheet`}
      busy="Downloading and checking images…"
      variant="secondary"
    />
  );
}

export function ReviewImagesButton({ brandId, sku, all }: { brandId: string; sku: string; all: boolean }) {
  return (
    <ActionButton
      run={() => reviewSkuImagesAction({ brand_id: brandId, sku, all })}
      icon={all ? <RotateCw className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      label={all ? "Ask Claude to review every image again" : "Ask Claude to review the new images"}
      busy="Claude is looking at the images… (10 to 20 seconds each)"
      variant={all ? "secondary" : "primary"}
    />
  );
}

export function CreativeBriefButton({ brandId, sku, hasBrief, stale }: { brandId: string; sku: string; hasBrief: boolean; stale: boolean }) {
  return (
    <ActionButton
      run={() => writeCreativeBriefAction({ brand_id: brandId, sku })}
      icon={hasBrief ? <RotateCw className="size-4" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
      label={hasBrief ? "Rewrite the creative brief" : "Write the creative brief"}
      busy="Claude is writing the brief… (up to a minute)"
      variant={hasBrief && !stale ? "secondary" : "primary"}
    />
  );
}

/** Shot type picker, "make main" and "remove" for one image. */
export function ImageControls({ id, shotType, shotTypeBy, isMain, fileName }: { id: string; shotType: ShotType | null; shotTypeBy: "ai" | "team" | null; isMain: boolean; fileName: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const run = (call: () => Promise<ActionResult>) =>
    start(async () => {
      setError(null);
      const res = await safeAction(call);
      if (!res.ok) return setError(res.error);
      router.refresh();
    });
  return (
    <div className="space-y-2 text-xs">
      <label className="block">
        <span className="font-semibold text-navy-800">Shot type {shotTypeBy === "ai" ? <span className="font-normal text-muted">(by Claude)</span> : shotTypeBy === "team" ? <span className="font-normal text-muted">(set by your team)</span> : null}</span>
        <select
          className="mt-1 block h-9 w-full rounded-lg border border-line bg-white px-2 text-xs text-navy-900"
          value={shotType ?? ""}
          disabled={pending}
          onChange={(e) => run(() => setShotTypeAction({ id, shot_type: e.target.value || null }))}
        >
          <option value="">Not set</option>
          {SHOT_TYPES.map((t) => (
            <option key={t} value={t}>
              {SHOT_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        {!isMain ? (
          <button type="button" disabled={pending} onClick={() => run(() => makeMainImageAction(id))} className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:text-brand-700">
            <Star className="size-3.5" aria-hidden /> Make main image
          </button>
        ) : null}
        {confirming ? (
          <span className="inline-flex items-center gap-2">
            <button type="button" disabled={pending} onClick={() => run(() => deleteCreativeImageAction(id))} className="font-semibold text-red-700 hover:text-red-800">
              Yes, remove
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="text-muted hover:text-navy-900">
              Cancel
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="inline-flex items-center gap-1 text-muted hover:text-red-700" aria-label={`Remove ${fileName}`}>
            <Trash2 className="size-3.5" aria-hidden /> Remove
          </button>
        )}
        {pending ? <Loader2 className="size-3.5 animate-spin text-muted" aria-hidden /> : null}
      </div>
      {error ? <p className="text-red-700">{error}</p> : null}
    </div>
  );
}
