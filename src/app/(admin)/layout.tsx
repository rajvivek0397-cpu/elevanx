import { AppShell } from "@/components/layout/app-shell";
import { requireWorkspace } from "@/lib/auth/session";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const ws = await requireWorkspace();
  return (
    <AppShell organizationName={ws.organization.name} email={ws.user.email} role={ws.role}>
      {children}
    </AppShell>
  );
}
