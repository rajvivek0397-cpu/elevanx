import { notFound } from "next/navigation";
import { PortalShell } from "@/components/portal/portal-shell";
import { requireClientBrand } from "@/lib/auth/session";
import { uuidSchema } from "@/lib/validation/shared";

export default async function PortalLayout({ children, params }: { children: React.ReactNode; params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  if (!uuidSchema.safeParse(brandId).success) notFound();
  const ctx = await requireClientBrand(brandId);
  return (
    <PortalShell
      brandId={ctx.brand.id}
      brandName={ctx.brand.name}
      agencyName={ctx.brand.agencyName}
      email={ctx.user.email}
      role={ctx.canAct ? "client" : "view only"}
    >
      {children}
    </PortalShell>
  );
}
