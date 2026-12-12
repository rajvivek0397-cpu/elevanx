# ElevanX – AI & System Architecture

> Reference document 2 of 5 for **ElevanX – AI E-commerce Accelerator | Master Development**.
> Status as of 12 December 2026. **Built** = on `main`; **In PR** = open pull request; **Planned** = not started.
> Source of truth: repository `rajvivek0397-cpu/elevanx`.

---

## 1. Target architecture (from the business plan)

```
                         ELEVANX  –  AI E-commerce Accelerator
          ┌────────────────────┬──────────────────────┬────────────────────┐
          │   Admin Portal     │    Client Portal     │ Internal AI Workspace│
          │  (BUILT)           │    (PLANNED)         │  (BUILT: /agents)    │
          └─────────┬──────────┴──────────┬───────────┴──────────┬─────────┘
                    │                     │                      │
          ┌─────────▼─────────────────────▼──────────────────────▼─────────┐
          │            ElevanX AI Orchestrator  (PLANNED)                   │
          │  understands the request · picks agents · shares brand context  │
          │  coordinates multi-agent work · asks for approval               │
          └─────────┬───────────────────────────────────────────────────────┘
                    │
  ┌────────┬────────┼─────────┬──────────┬─────────┬──────────┬──────────┬──────────┐
  │ Brand  │Product │ Content │ Creative │ Market  │ Pricing  │Inventory │ Ads &    │ Marketplace
  │ Audit  │ Intel  │& Listing│ Intel    │Research │ & Market │& Warehse │ Perf     │ Performance
  └────────┴────────┴─────────┴──────────┴─────────┴──────────┴──────────┴──────────┘
        + Business operations: Sales agent (BUILT) · Client Onboarding (IN PR #28)
                    │
          ┌─────────▼──────────────────────────────────────────────────────┐
          │  Shared brand database: Supabase Postgres + RLS  (BUILT)        │
          │  Products · Listings · Sales · Inventory · Ads · Competitors ·  │
          │  Images · Reports · Tasks · Activity                            │
          └─────────┬──────────────────────────────────────────────────────┘
                    │
          ┌─────────▼──────────────────────────────────────────────────────┐
          │  Outputs: brand health overview (dashboard) · client report PDF │
          │  approvals · CSV exports                     (BUILT)            │
          └────────────────────────────────────────────────────────────────┘
```

**How it works today:** there is no orchestrator yet. The ElevanX team opens an agent page in the Admin Portal, picks a brand and runs it. Agents share data through the database (each one reads what earlier agents saved for that brand), not through an AI router.

## 2. Technology stack

| Layer | Planned | In use now |
| --- | --- | --- |
| Development | Claude Code | Claude Code (all PRs in the repo) |
| AI | Claude API | `@anthropic-ai/sdk`; Claude **Haiku 5.5** (`claude-haiku-5-5`) and **Opus 5.5** (`claude-opus-5-5`) |
| Frontend | Next.js + React | **Next.js 16** (App Router, Server Actions, `proxy.ts`), **React 19**, TypeScript |
| Styling | Tailwind CSS | **Tailwind CSS 4**, `lucide-react` icons. Design: premium B2B SaaS, white background, dark navy type, orange accent |
| Database / Auth | Supabase | Supabase Postgres + Auth via `@supabase/ssr`, **RLS on every table** |
| Storage | Supabase Storage | **Not used yet.** Uploaded files are parsed and their rows stored; image thumbnails and reduced copies are stored in the database row; original files are not kept |
| Automation | n8n | **Deferred.** Long jobs use Next.js `after()` and browser-driven batches |
| Charts | Recharts | Recharts |
| Validation | Zod | Zod 4 (forms, Server Actions, CSV rows, AI JSON output) |
| File parsing | Excel / CSV | PapaParse (CSV/TSV), `read-excel-file` (.xlsx), HTML/.xls handling for marketplace downloads |
| Images | Image service | `sharp` for measuring and resizing; Claude vision for content checks |
| HTML parsing | — | `node-html-parser` (website audit) |
| Hosting | Vercel | Vercel (free tier during development) |
| Tests | — | Vitest (unit, ~270 tests) + `scripts/test-db.sh` (RLS suites on plain Postgres) |
| Reporting | Looker Studio | In-app dashboard + printable client report PDF instead |

## 3. Code layout

```
src/
  app/
    (auth)/login, signup          Supabase email auth
    onboarding/                   create the first workspace (organization)
    (admin)/                      Admin Portal pages, one folder per module
      dashboard brands products audits reports agents
      intelligence listings creatives research pricing inventory ads performance
      sales  client-onboarding (PR #28)
    page.tsx                      public marketing homepage
  components/                     ui/, layout (app-shell sidebar), feature components
  lib/
    actions/     Server Actions: check session → validate with Zod → call a service
    services/    Data access (server-only); every query scoped to the active organization
    domain/      PURE business logic, no DB or AI: fees, margins, forecasts, ACoS,
                 leakage, checks, sheet column matching, client report, brand overview
    ai/          The AI half of each agent: prompt, JSON schema, Claude call
    audit-engine/ Brand Health Audit: collect → extract → analyse; launch audit; safe-fetch
    images/      image measurement (sharp)
    validation/  Zod schemas shared by forms, actions, importers and AI output
    auth/session.ts   current user + active organization + role
    supabase/    server, browser and proxy clients
  types/database.ts   typed Supabase schema
supabase/
  migrations/   SQL schema, RLS, grants (one file per module)
  sql-editor/   the same migrations rewritten for the Supabase SQL Editor (one-statement / 4-step)
  tests/        RLS test suite per module
tests/          Vitest unit tests + fixtures (sample Steelnest files, creative images)
```

The business plan's proposed `agents/`, `workflows/`, `integrations/` top-level folders map to this layout as: each agent = `lib/domain/<agent>.ts` (rules) + `lib/ai/<agent>.ts` (AI) + `lib/services/<agent>.ts` (data) + `lib/actions/<agent>.ts` (entry point) + `app/(admin)/<route>/` (UI). Adding or removing an agent touches only those files plus one entry in `lib/domain/agents.ts`, the sidebar, and `services/schema.ts`.

## 4. The standard agent pattern

Every agent follows the same two-half design:

```
 Upload / form ─► Parse + match columns (domain/*-sheet.ts, Zod) ─► store rows (RLS)
                                                                        │
                    ┌───────────────────────────────────────────────────┘
                    ▼
        RULE HALF (domain/*.ts, plain code, free, deterministic, unit tested)
        fees · margins · stock cover · forecasts · ACoS/ROAS/TACoS · leakage ₹ ·
        checks and scores · price bands · image pixel measurements
                    │   computed facts only
                    ▼
        AI HALF (ai/*.ts, optional, needs ANTHROPIC_API_KEY)
        Claude interprets the numbers → JSON matching a fixed schema
        → validated with Zod → stored with ai_model + inputs_hash
                    │
                    ▼
        Review in the Admin Portal → approve / edit / export → client report
```

Rules that every agent follows:

1. **AI never does arithmetic.** Prices, margins, fees, stock, forecasts, percentages and rupee figures are computed in code and passed to Claude as facts.
2. **Structured output.** Calls use `output_config` with a JSON schema and the response is re-validated with Zod before it is stored.
3. **Refusal fallback** is switched on for the analysis calls, and SDK errors are turned into short admin-safe messages (`describeClaudeError`).
4. **Reuse instead of re-calling.** Reports store an `inputs_hash`; if the inputs haven't changed the saved report is reused. Product Intelligence and Listing items store a `content_hash`/`facts_hash` and a `PROMPT_VERSION`, so unchanged SKUs reuse earlier AI output.
5. **Grounding guards.** Listing copy is checked by a guard that flags numbers or claims not in the product data; creative briefs may only use facts from the product details; market research labels every note by source.
6. **Graceful without AI.** If the key is missing or a call fails, the rule-based results still show and the AI section says it is switched off or failed.
7. **The API key stays on the server** (`server-only` modules); only the Supabase publishable key reaches the browser.

## 5. Model strategy

| Model | Used for | Where |
| --- | --- | --- |
| **Claude Haiku 5.5** (`CLAUDE_FAST_MODEL`) | Extraction, categorisation and routine copy, in batches | Audit page/image observations; Product Intelligence SKU categorisation (batches of 20); Listing & Content copy (batched, prompt caching) |
| **Claude Opus 5.5** (`CLAUDE_ANALYSIS_MODEL`) | Analysis, reasoning, reports, vision judgements | Audit report; launch readiness; Product Intelligence catalogue summary; Pricing, Inventory, Ads, Marketplace Performance reports; Creative vision checks and briefs; Market Research (with web search); Sales agent (with web search); Client onboarding request (PR #28) |

Server tools used: **web search** (Market Research, Sales agent) with every source linked back. **Vision**: image blocks in Brand Health Audit and Creative Intelligence.

Cost levers in place: cheap model for bulk work, batching, prompt caching (`cache_control`) on repeated instructions, hash-based reuse, never sending the whole catalogue in one call. Not yet in place: Message Batches API discounts, token/cost logging per run.

## 6. Long-running work

| Mechanism | Used by |
| --- | --- |
| Server Action starts the job, continues with Next.js `after()` inside the page's `maxDuration` (300 s); a run not finished after 7 minutes shows as stopped and can be retried | Brand Health Audit |
| Browser drives a series of short requests (keep the page open; *Continue* resumes) | Product Intelligence AI step, Listing & Content generation |
| Single request with `maxDuration` 120–300 s | Market Research, Creative Intelligence, Marketplace Performance, Inventory, Ads, Pricing reports |

Planned: a job queue / n8n for scheduled and recurring work (weekly performance reviews, follow-up reminders, imports).

## 7. Security architecture

- **Multi-tenant from day one.** Every business row has an `organization_id`; users join organizations through `organization_members` with a role (`owner`, `admin`, `member`, `viewer`).
- **RLS on every table**, no public policies, no grants to `anon`. Helper functions `is_org_member`, `has_org_role`, `can_write_org`.
- **Composite foreign keys** `(organization_id, brand_id)` so a row can never point at another tenant's brand.
- **Append-only** activity log and history tables; writes record `auth.uid()`.
- **Service-role key never used.** Writes run as the signed-in user through Server Actions, which re-check the session and re-validate input; RLS is the final guard.
- **SSRF-safe fetcher** (`audit-engine/safe-fetch.ts`): every URL and redirect hop is resolved and refused if private, loopback, cloud-metadata or non-standard port; size and time caps on pages and images.
- **Uploaded rows re-validated on the server**; the browser preview is a convenience only.
- **No marketplace passwords** (PR #28 refuses passwords, OTPs and secrets in form and DB).
- Every module ships an RLS test file (cross-tenant denied, viewer read-only, anon denied).

## 8. Shared data flow between agents

```
Product catalogue ─────────────┐
SKU sheet ─► Product Intelligence ─┬─► Listing & Content ─► approved CSV export
                                   ├─► Pricing & Market ◄── unit costs, competitor prices, fee tables
                                   ├─► Creative Intelligence ◄── images (upload or sheet links)
                                   └─► Launch readiness audit ◄── Pricing fee settings
Marketplace reports ─► Brand Health Audit (sales leakage ₹)
                    └─► Marketplace Performance (history, trends, health)
Stock + sales history ─► Inventory & Warehouse
Ad reports + total sales ─► Ads & Performance ──► search terms ─┐
Competitor exports + search terms + Pricing competitor prices ──┴► Market Research
All saved agent outputs ─► Dashboard brand health overview + Client report PDF
Client Onboarding (PR #28) reads: PI upload, Creative images, Marketplace reports,
   Pricing costs, Inventory uploads; shares target marketplaces with Market Research
Sales agent reuses the audit engine's page reader and report; "won" → new brand
```

## 9. Orchestrator design (Planned)

The orchestrator will be added once the specialist agents are reliable. Proposed design, built on what exists:

1. **Agent registry as the routing table.** `src/lib/domain/agents.ts` already lists every agent with slug, status, needs and whether it uses Claude. The orchestrator routes only to agents with status `beta`/`live`.
2. **Brand context pack.** A service that assembles a compact brand summary from the latest saved outputs (the same data the client report and brand overview already gather), so agents and the router share context without re-sending raw data.
3. **Router call** on Haiku with tool definitions, one tool per agent action; Opus for multi-step plans.
4. **Approval gate.** Any action that changes something outside ElevanX (publish, price change, email send) creates an approval record and waits.
5. **Run log.** A generic `agent_runs` table (status, model, token usage, cost, error) for every call, feeding per-client API cost tracking.

## 10. Integrations

| Integration | Status |
| --- | --- |
| Excel / CSV / TSV / .xls(HTML) uploads with automatic column matching | Built |
| Public website crawl + Shopify `/products.json` feed | Built (audit) |
| Claude web search | Built (Market Research, Sales) |
| Amazon SP-API, Flipkart Seller Hub, Shopify Admin API, Walmart, eBay | Planned, one marketplace at a time after paying clients |
| Email sending / CRM sync | Planned (Sales agent drafts only; team sends manually) |
| n8n workflows | Planned |
| Supabase Storage for original files and report archives | Planned |
| Image generation service | Planned (Creative briefs today, no generated images) |

## 11. Environment and deployment

- `.env.local`: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, optional `ANTHROPIC_API_KEY` (server only).
- Database updates: apply `supabase/migrations/` oldest first (CLI `supabase db push`), or paste the matching file from `supabase/sql-editor/` into the Supabase SQL Editor. The app shows a "run the database update" notice when a module's tables are missing.
- Supabase Auth: Site URL = app URL; redirect `<app-url>/auth/confirm`.
- Hosting: Vercel; set env vars in Project → Settings → Environment Variables and redeploy.
