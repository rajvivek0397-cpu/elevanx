# ElevanX

AI e-commerce accelerator for Indian D2C and retail brands. This repository holds the **ElevanX admin portal**: the internal app the ElevanX team uses to onboard brands, manage product catalogues and track audits.

## What's in this milestone

| Module | What it does |
| --- | --- |
| **Dashboard** | Onboarded brands, registered SKUs, pending onboarding, completed audits, pending tasks, recent activity, and two charts. Every number is a live count from the workspace. |
| **Brands** | Add and edit brands (name, website, category, country, contact), change onboarding status, view the brand profile with tasks and audits. |
| **Product catalogue** | Add, edit and delete products; search by SKU; filter by category and brand; MRP and selling price in ₹ with discount. CSV upload with a dry-run preview that flags invalid rows and duplicate SKUs (inside the file and already in the catalogue). |
| **Product intelligence** (beta) | Upload a brand's SKU sheet (Excel or CSV, up to 500 SKUs). Plain-code checks score every SKU, list missing attributes and flag listing problems (titles, content, images, price vs MRP, HSN, GST, barcodes, duplicates). An optional AI step uses Claude to map marketplace categories and write catalogue opportunities. Results are saved per brand. |
| **AI agents** | The eight planned agents with their status. Product Intelligence is usable in beta; the rest are planned or in development. |
| **Brand audits** | Pick a brand, confirm its website and queue an audit job. Jobs show their status only. No audit engine is connected yet, so jobs stay *Queued* and no findings are generated. |

## Stack

Next.js 16 (App Router, Server Actions, `proxy.ts`), React 19, TypeScript, Tailwind CSS 4, Supabase (Postgres, Auth, RLS) via `@supabase/ssr`, Zod 4, Recharts, PapaParse, Vitest.

## Architecture

```
src/
  app/                 Routes only: (auth) login/signup, onboarding, (admin) pages
  components/          Reusable UI (ui/), layout, and feature components
  lib/
    actions/           Server Actions: auth check, Zod validation, then a service call
    services/          Data access (server-only). Every query is scoped to the active organization
    validation/        Zod schemas shared by forms, actions and the CSV importer
    domain/            Pure business logic and constants (CSV analysis, formatting, agent roadmap)
    auth/session.ts    Current user and active workspace (organization + role)
    supabase/          Server, browser and proxy clients
  types/database.ts    Typed Supabase schema
supabase/
  migrations/          SQL schema, RLS policies and grants
  tests/               RLS test suite (runs on plain Postgres)
tests/                 Unit tests (Vitest)
```

### Security model

- **Multi-tenant from day one.** Every business row has an `organization_id`. Users belong to organizations through `organization_members` with a role: `owner`, `admin`, `member` (can edit) or `viewer` (read-only). Client organizations can be added later with the same model.
- **RLS on every table**, no public or unrestricted policies, and no grants to the `anon` role. Products, imports, audits and tasks reference their brand with a composite foreign key, so a row can never point at another tenant's brand.
- **The activity log is append-only** and every write records the real user (`auth.uid()`), which RLS enforces.
- **Only the publishable (anon) key is used.** The app never needs the service-role key. Writes run as the signed-in user through Server Actions, which re-check the session, re-validate input with Zod, and rely on RLS as the final guard.
- **CSV rows are re-validated on the server** before anything is written; the browser preview is only a convenience.

## Getting started

1. **Create a Supabase project** (or use an existing one).
2. **Apply the schema.** Either paste each file in `supabase/migrations/` into the Supabase SQL editor, oldest first, or link the CLI and push:
   ```bash
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```
3. **Configure the app:**
   ```bash
   cp .env.example .env.local
   # fill in NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
   # optional: ANTHROPIC_API_KEY to turn on the AI steps
   ```
4. **Auth settings** in Supabase: set the Site URL to your app URL and add `<app-url>/auth/confirm` to the redirect URLs. Once your team has accounts, you can turn off public sign-ups.
5. **Run it:**
   ```bash
   npm install
   npm run dev
   ```
   Sign up, create your workspace, and start adding brands.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` / `npm run typecheck` | ESLint and TypeScript |
| `npm test` | Unit tests (CSV analysis, product intelligence checks, AI request shape, validation) |
| `npm run test:db` | Applies the migrations to a throwaway local Postgres database and runs the RLS test suite |

## Product intelligence

1. **Product intelligence > New analysis**, pick the brand and upload its product master (`.xlsx` or `.csv`). Column names are matched automatically (for example *Seller SKU*, *Product Name*, *Bullet Point 1*, *Image URL 1*, *HSN Code*, *GST %*). The header row may sit below title rows. Only SKU and title columns are required.
2. The **rule checks** run at once, in plain code, at no cost: completeness and readiness score per SKU (0 to 100), missing details, and listing problems with a suggested fix. Nothing is added to the product catalogue.
3. **Run AI analysis** (needs `ANTHROPIC_API_KEY`): `claude-haiku-5-5` categorises SKUs in batches of 20, then `claude-opus-5-5` writes the catalogue-level opportunities and next steps from the computed numbers. The summary call has Anthropic's server-side refusal fallback switched on. Products unchanged since an earlier analysis of the same brand reuse their earlier AI results. A 250-SKU sheet costs about ₹20 of API usage (estimate).

The AI step runs as a series of short requests from the browser, so keep the page open until it finishes; if it stops, *Continue AI analysis* picks up where it left off.

## CSV format

Required columns: `sku`, `name`, `mrp`, `selling_price`. Optional: `category`. Common marketplace names are recognised too (for example *Seller SKU*, *Product Name*, *Selling Price*). Prices may include `₹`, `Rs.` or thousands separators. Up to 2,000 rows and 2 MB per file. SKUs are unique per brand, ignoring case and surrounding spaces. Selling price may not exceed MRP.

## Not built yet

- The other AI agents, including the audit engine that would pick up queued audit jobs.
- Inviting teammates and changing roles (memberships are currently created when a workspace is set up).
- Client-facing dashboards for brands.
