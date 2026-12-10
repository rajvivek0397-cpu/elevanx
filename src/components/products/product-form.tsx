"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { discountPercent, formatINR } from "@/lib/domain/format";
import type { ActionResult } from "@/lib/validation/shared";
import type { Tables } from "@/types/database";

type Action = (prev: ActionResult<{ id: string }> | null, formData: FormData) => Promise<ActionResult<{ id: string }>>;

export function ProductForm({
  action,
  brands,
  categories,
  product,
  defaultBrandId,
}: {
  action: Action;
  brands: { id: string; name: string }[];
  categories: string[];
  product?: Tables<"products">;
  defaultBrandId?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  const router = useRouter();
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  const [mrp, setMrp] = useState(product ? String(product.mrp) : "");
  const [sp, setSp] = useState(product ? String(product.selling_price) : "");

  useEffect(() => {
    if (state?.ok) router.push("/products");
  }, [state, router]);

  const m = Number(mrp);
  const s = Number(sp);
  const preview = m > 0 && s > 0 ? (s > m ? "Selling price is above MRP" : `${discountPercent(m, s)}% off MRP · saves ${formatINR(m - s)}`) : null;

  return (
    <form action={formAction} className="space-y-6" noValidate>
      {state && !state.ok ? <Alert tone="error">{state.error}</Alert> : null}
      <Card>
        <CardBody className="grid gap-5 sm:grid-cols-2">
          <Field label="Brand" htmlFor="brand_id" error={fe?.brand_id} required className="sm:col-span-2">
            <Select id="brand_id" name="brand_id" defaultValue={product?.brand_id ?? defaultBrandId ?? ""} required invalid={!!fe?.brand_id}>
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
          <Field label="SKU" htmlFor="sku" error={fe?.sku} hint="Unique within the brand. Letters, numbers, . _ - /" required>
            <Input id="sku" name="sku" defaultValue={product?.sku} required maxLength={64} className="font-mono" invalid={!!fe?.sku} />
          </Field>
          <Field label="Category" htmlFor="category" error={fe?.category}>
            <Input id="category" name="category" list="category-options" defaultValue={product?.category ?? ""} maxLength={80} invalid={!!fe?.category} />
            <datalist id="category-options">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Product name" htmlFor="name" error={fe?.name} required className="sm:col-span-2">
            <Input id="name" name="name" defaultValue={product?.name} required maxLength={200} invalid={!!fe?.name} />
          </Field>
          <Field label="MRP (₹)" htmlFor="mrp" error={fe?.mrp} required>
            <Input id="mrp" name="mrp" type="number" inputMode="decimal" min="0.01" step="0.01" value={mrp} onChange={(e) => setMrp(e.target.value)} required invalid={!!fe?.mrp} />
          </Field>
          <Field label="Selling price (₹)" htmlFor="selling_price" error={fe?.selling_price} hint={preview ?? "Cannot be more than MRP."} required>
            <Input id="selling_price" name="selling_price" type="number" inputMode="decimal" min="0.01" step="0.01" value={sp} onChange={(e) => setSp(e.target.value)} required invalid={!!fe?.selling_price} />
          </Field>
        </CardBody>
      </Card>
      <div className="flex justify-end gap-2">
        <ButtonLink href="/products" variant="secondary">
          Cancel
        </ButtonLink>
        <SubmitButton>{product ? "Save changes" : "Add product"}</SubmitButton>
      </div>
    </form>
  );
}
