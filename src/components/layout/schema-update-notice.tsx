import { DatabaseZap } from "lucide-react";
import { Card, CardBody } from "@/components/ui/card";

export function SchemaUpdateNotice({ missingMigrations }: { missingMigrations: string[] }) {
  return (
    <Card className="mx-auto max-w-2xl">
      <CardBody className="space-y-4 py-8">
        <span className="flex size-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <DatabaseZap className="size-5" aria-hidden />
        </span>
        <h1 className="font-display text-xl font-bold text-navy-900">Run the database update</h1>
        <p className="text-sm text-navy-800">
          This version of ElevanX needs new database tables or columns that are not in your Supabase project yet. Nothing is lost; the app just can&apos;t load
          until the update is applied.
        </p>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-navy-800">
          <li>Open your project at supabase.com and go to <strong>SQL Editor → New query</strong>.</li>
          <li>
            Copy the whole contents of each file below from the <code className="rounded bg-canvas px-1">supabase/migrations</code> folder, in this order, paste it and
            press <strong>Run</strong>:
            <ul className="mt-2 space-y-1">
              {missingMigrations.map((m) => (
                <li key={m}>
                  <code className="break-all rounded bg-canvas px-1.5 py-0.5 text-xs">{m}</code>
                </li>
              ))}
            </ul>
          </li>
          <li>
            If it says <em>Only singular query allowed</em> or <em>Expected: an SQL statement</em>, your SQL box runs one command at a time. Use the files in{" "}
            <code className="rounded bg-canvas px-1">supabase/sql-editor/</code> ending in <code className="rounded bg-canvas px-1">-step-by-step.sql</code> instead,
            running each numbered step on its own.
          </li>
          <li>Reload this page.</li>
        </ol>
      </CardBody>
    </Card>
  );
}
