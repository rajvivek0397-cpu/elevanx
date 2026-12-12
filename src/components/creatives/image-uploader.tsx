"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2, Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { safeAction } from "@/components/ui/safe-action";
import { uploadCreativeImageAction } from "@/lib/actions/creative-intelligence";
import { cleanSku, guessSkuFromFileName, IMAGE_ACCEPT, MAX_IMAGE_BYTES, MAX_IMAGES_PER_SKU } from "@/lib/domain/creative-intelligence";

type Pick = { file: File; sku: string };
const NEW = "__new__";

/**
 * Upload product images, one file per request so big photos never hit the
 * request size limit. With a fixed SKU (the SKU page) every file goes to it;
 * on the brand page the SKU is guessed from each file name (e.g.
 * "ST-001-2.jpg") and falls back to the SKU picked in the list.
 */
export function CreativeImageUploader({ brandId, skus, fixedSku, claude }: { brandId: string; skus: { sku: string; name: string | null }[]; fixedSku?: string; claude: boolean }) {
  const router = useRouter();
  const [chosen, setChosen] = useState<string>(fixedSku ?? skus[0]?.sku ?? NEW);
  const [typed, setTyped] = useState("");
  const [picks, setPicks] = useState<Pick[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const fallbackSku = fixedSku ?? (chosen === NEW ? cleanSku(typed) : chosen);
  const skuList = skus.map((s) => s.sku);

  const onFiles = (files: FileList | null) => {
    setErrors([]);
    setNotice(null);
    if (!files?.length) return setPicks([]);
    const list = [...files].slice(0, MAX_IMAGES_PER_SKU * 5);
    const bad = list.filter((f) => f.size > MAX_IMAGE_BYTES).map((f) => `${f.name} is over 10 MB, the marketplace limit. Export it as a JPEG at 80 to 90% quality.`);
    setErrors(bad);
    // Upload in file-name order, so "-1", "-2"... become images 1, 2...
    const ok = list.filter((f) => f.size <= MAX_IMAGE_BYTES).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    setPicks(ok.map((file) => ({ file, sku: fixedSku ?? guessSkuFromFileName(file.name, skuList) ?? "" })));
  };

  const upload = () =>
    start(async () => {
      const todo = picks.map((p) => ({ ...p, sku: p.sku || fallbackSku }));
      if (todo.some((p) => !p.sku)) return setErrors(["Pick the SKU these images belong to, or type a new one."]);
      setErrors([]);
      setNotice(null);
      const failed: string[] = [];
      let saved = 0;
      let reviewed = 0;
      for (const [i, p] of todo.entries()) {
        setProgress(`Saving ${i + 1} of ${todo.length}: ${p.file.name}${claude ? " (Claude reviews each image: about 10 to 20 seconds each)" : ""}`);
        const form = new FormData();
        form.set("brand_id", brandId);
        form.set("sku", p.sku);
        form.set("file", p.file);
        const res = await safeAction(() => uploadCreativeImageAction(form));
        if (!res.ok) failed.push(`${p.file.name}: ${res.error}`);
        else {
          saved += 1;
          if (res.data?.reviewed) reviewed += 1;
          else if (res.data?.reviewError) failed.push(`${p.file.name} was saved, but Claude's review failed: ${res.data.reviewError}`);
        }
      }
      setProgress(null);
      setPicks([]);
      setErrors(failed);
      if (saved) setNotice(`Saved ${saved} image${saved === 1 ? "" : "s"}${reviewed ? `, ${reviewed} reviewed by Claude` : ""}.`);
      router.refresh();
    });

  return (
    <div className="space-y-4">
      {!fixedSku ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="SKU" htmlFor="ci-sku" hint="Files named with a SKU (e.g. SAMPLE-ST-001-2.jpg) go to that SKU automatically.">
            <Select id="ci-sku" value={chosen} onChange={(e) => setChosen(e.target.value)}>
              {skus.map((s) => (
                <option key={s.sku} value={s.sku}>
                  {s.sku}
                  {s.name ? ` · ${s.name.slice(0, 60)}` : ""}
                </option>
              ))}
              <option value={NEW}>A SKU not in the list…</option>
            </Select>
          </Field>
          {chosen === NEW ? (
            <Field label="Type the SKU" htmlFor="ci-new-sku">
              <Input id="ci-new-sku" value={typed} maxLength={64} onChange={(e) => setTyped(e.target.value)} placeholder="e.g. ST-LB-900" />
            </Field>
          ) : null}
        </div>
      ) : null}

      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line bg-canvas/60 px-6 py-8 text-center hover:border-brand-300 hover:bg-brand-50/40">
        <ImagePlus className="size-6 text-brand-600" aria-hidden />
        <span className="text-sm font-semibold text-navy-900">Choose product images</span>
        <span className="text-xs text-muted">JPEG or PNG, up to 10 MB each. Pick several at once; the first one becomes the main image if the SKU has none yet.</span>
        <input
          type="file"
          multiple
          accept={IMAGE_ACCEPT}
          className="sr-only"
          onChange={(e) => {
            onFiles(e.target.files);
            // Clear the chooser so picking the same files again still works.
            e.target.value = "";
          }}
        />
      </label>

      {picks.length ? (
        <div className="space-y-3 rounded-xl border border-line bg-canvas/60 p-4 text-sm">
          <ul className="space-y-1">
            {picks.map((p) => (
              <li key={p.file.name + p.file.size} className="flex flex-wrap justify-between gap-2">
                <span className="break-all">{p.file.name}</span>
                <span className="text-muted">{p.sku || fallbackSku || "pick a SKU"}</span>
              </li>
            ))}
          </ul>
          <Button type="button" onClick={upload} disabled={pending}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Upload className="size-4" aria-hidden />}
            {pending ? "Saving…" : `Save ${picks.length} image${picks.length === 1 ? "" : "s"}`}
          </Button>
        </div>
      ) : null}

      {progress ? <Alert tone="info">{progress}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {errors.length ? (
        <Alert tone="error">
          <ul className="list-disc space-y-1 pl-4">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
    </div>
  );
}
