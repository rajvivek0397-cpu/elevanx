import { AppShell } from "@/components/layout/app-shell";
import { SchemaUpdateNotice } from "@/components/layout/schema-update-notice";
import { requireWorkspace } from "@/lib/auth/session";
import { getSchemaStatus } from "@/lib/services/schema";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const ws = await requireWorkspace();
  const schema = await getSchemaStatus();
  return (
    <AppShell organizationName={ws.organization.name} email={ws.user.email} role={ws.role}>
      {schema.ok ? children : <SchemaUpdateNotice missingMigrations={schema.missingMigrations} />}
    </AppShell>
  );
}
