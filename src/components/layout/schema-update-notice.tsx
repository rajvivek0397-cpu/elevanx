import { DatabaseZap } from "lucide-react";
import { Card, CardBody } from "@/components/ui/card";
import type { MissingMigration } from "@/lib/services/schema";

const code = "break-all rounded bg-canvas px-1.5 py-0.5 text-xs";

export function SchemaUpdateNotice({ missingMigrations }: { missingMigrations: MissingMigration[] }) {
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
        <p className="text-sm font-semibold text-navy-900">
          {missingMigrations.length === 1 ? "1 update is missing:" : `${missingMigrations.length} updates are missing. Do them in this order:`}
        </p>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-navy-800">
          {missingMigrations.map((m) => (
            <li key={m.migration}>
              {m.editorFile ? (
                <>
                  <code className={code}>supabase/sql-editor/{m.editorFile}</code>
                  <span className="mt-0.5 block text-xs text-muted">
                    or, if your SQL box takes a whole file at once, <code className={code}>supabase/migrations/{m.migration}</code>
                  </span>
                </>
              ) : (
                <code className={code}>supabase/migrations/{m.migration}</code>
              )}
            </li>
          ))}
        </ol>
        <p className="text-sm font-semibold text-navy-900">How to run a file</p>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-navy-800">
          <li>
            Open your project at supabase.com and go to <strong>SQL Editor → New query</strong>.
          </li>
          <li>
            Open the file. It is split into numbered steps. Copy only the lines between <em>STEP 1 START</em> and <em>STEP 1 END</em>, paste them into the empty box and
            press <strong>Run</strong>.
          </li>
          <li>Wait for &ldquo;Success&rdquo;, clear the box, and do the next step the same way until the last one.</li>
          <li>
            If a step says something <em>already exists</em>, that part was done before: carry on with the next step.
          </li>
          <li>Reload this page.</li>
        </ol>
      </CardBody>
    </Card>
  );
}
