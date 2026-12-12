# ElevanX tech stack: what we use, what the plan asks for, and why

_Last checked: 12 December 2026, against the code on `main` after PR 34, plus the changes in this PR._

This file compares the technology plan for the Brand Health Audit agent and the Product Intelligence / Listing agent with what ElevanX actually runs today. Where we differ from the plan, it says why.

## 1. Short answer

- **The plan and the app agree on almost everything.** Next.js, TypeScript, Tailwind, Supabase with row-level security, Recharts, the Claude API on the server, scoring in TypeScript, and an HTML report with a PDF download are all in place.
- **Three deliberate differences:**
  1. The crawler is written in **TypeScript (Node.js)**, not Python, and does **not use Playwright or BeautifulSoup**.
  2. Image checks use **sharp** (a Node.js image library), not Python image processing.
  3. Background work runs on the **app's own job queue** (the `audit_jobs` table plus Next.js `after()`), not n8n.

  The reason is the same for all three: the app runs on serverless hosting (Vercel-style), where Python processes and a headless browser can't run inside a request. Keeping everything in one TypeScript codebase also means one language, one set of tests, and one deployment.
- **This PR closes the real gaps** in the report sections, the finding fields, the Amazon and Flipkart templates, the catalogue export, and sending missing product details back to the client. See section 5.

## 2. Stage by stage

| Stage | The plan says | What we use now | Must change? |
|---|---|---|---|
| URL submission | Next.js | Next.js 16 (App Router) with a server action and `POST /api/audits` | No |
| Website crawling | Python or Node.js crawler | Node.js crawler in TypeScript (`src/lib/audit-engine/crawl.ts`, `discover.ts`) | No. The plan allows Node.js |
| HTML extraction | BeautifulSoup / Playwright where needed | `node-html-parser` (the Node.js equivalent of BeautifulSoup), plus JSON-LD product data (`extract.ts`) | No. Playwright is optional in the plan; see section 3 |
| Product extraction | Structured parsing | Structured parsing of JSON-LD, meta tags and page text into typed records validated with Zod | No |
| Image checks | Python image processing | `sharp` (Node.js) for size and resolution (`src/lib/images/inspect.ts`), and Claude looks at up to 4 product photos | No. Same checks, different library |
| Website checks | Deterministic rules | 26 fixed rule checks in code (`checks.ts`) | No |
| AI reasoning | Claude API | Claude API through the official SDK, on the server only, with a strict output schema. Opus for analysis, Haiku for bulk product work | No |
| Scoring | TypeScript calculation engine | TypeScript, `website-audit-scoring.ts` and the new `website-audit-sections.ts`. Claude never sets a score | No |
| Storage | Supabase | Supabase Postgres with row-level security on every table, plus Supabase Storage for files | No |
| Report | HTML/PDF | Interactive web report (agency page and client portal). PDF through the browser's "Save as PDF" with print styles | No. A server-made PDF file can be added later if needed |
| Workflow | n8n or application job queue | Application job queue: `audit_jobs` rows with stage and progress, run with Next.js `after()` | No. The plan allows a job queue |

### Responsible crawling (already in place)

- `robots.txt` is read and respected; blocked pages are skipped and listed in the report.
- No logins, CAPTCHAs or anti-bot protections are bypassed. Blocked or unreadable pages show as "Not checked" and are never counted as fails.
- Limits: at most 12 pages per site (home + 11), 4 product pages, 2 category pages, 15 link checks, 4 images up to 3.5 MB, 3 requests at a time, 75 seconds for the whole crawl.
- Every address and every redirect is checked so the crawler can't be pointed at private or internal networks (`safe-fetch.ts`).
- The crawler identifies itself with its own user agent.

## 3. Why not Python, Playwright or n8n (for now)

| Option | Why we haven't used it | When to add it |
|---|---|---|
| **Python crawler (BeautifulSoup)** | It needs a separate server. Our app is one TypeScript codebase on serverless hosting. `node-html-parser` does the same job here. | If we need Python-only libraries (for example advanced image analysis), as a separate small service. |
| **Playwright (headless browser)** | It can't run inside a serverless request, it's slow and costly, and it's mostly needed for sites that only show content after JavaScript runs. Most Indian D2C stores (Shopify, WooCommerce) serve their product data in the HTML and JSON-LD. | If many client sites show "products not found" because they are JavaScript-only. It would then run as a separate worker, still respecting `robots.txt` and never bypassing protections. |
| **n8n** | Our job queue already tracks stage, progress, retries and admin approval inside the app, with the same login and data security. n8n would be a second system to host and secure. | For scheduled jobs across tools (for example monthly reports emailed to clients), n8n can call our API. |
| **Five separate AI agents** | Matches the plan: we deliberately built **one application with five internal parts**, not five agents. | n/a |

## 4. The five internal components

The plan asks for one application with five internal parts. This is how they map to the code:

| Component | What it does | Where it lives |
|---|---|---|
| 1. Crawler | Reads publicly accessible pages, robots.txt and sitemap | `src/lib/audit-engine/crawl.ts`, `discover.ts`, `safe-fetch.ts` |
| 2. Extractor | Turns HTML into structured page and product data | `src/lib/audit-engine/extract.ts`, `src/lib/images/inspect.ts` |
| 3. Rules Engine | 26 objective checks; scores worked out in code | `src/lib/audit-engine/checks.ts`, `src/lib/domain/website-audit-scoring.ts` |
| 4. Claude Analyst | Explains only the measured evidence; quotes are verified against the page | `src/lib/audit-engine/interpret.ts`, `findings.ts` |
| 5. Report Generator | Report sections, priorities, roadmap, services; web report and PDF | `src/lib/domain/website-audit-sections.ts`, `src/components/audits/` |

### Folder layout: why we kept ours

The plan suggests `src/agents/brand-audit/{crawler,extractors,rules,analyst,report}`. Our code is organised by **layer** instead:

- `src/lib/audit-engine/`: the audit pipeline (the plan's `agents/brand-audit`)
- `src/lib/domain/`: pure calculations with no database or network, so they're easy to test
- `src/lib/ai/`: Claude prompts and schemas per agent (the plan's `prompts/` and `schemas/`)
- `src/lib/services/`: database reads and writes
- `src/lib/validation/`: Zod schemas
- `src/app/`: pages (`(admin)` is the plan's `admin/`, `portal/` is `client/`, `api/` is `api/`)
- `supabase/migrations/`, `tests/`: same as the plan

Every agent already follows this layout. Moving files only to match the suggested names would touch hundreds of imports, add risk and give no new feature, so we didn't do it. The mapping table above gives the same clarity.

## 5. Gaps found and what this PR changes

### Brand Health Audit report

| Plan item | Before | Now |
|---|---|---|
| Six report sections: website health, product content, image health, SEO, marketplace readiness, pricing & competitive readiness | Six *technical* categories (SEO, product listing, UX, conversion, trust, technical) | Both. The overall score still uses the six technical categories; the report now also shows the six plan sections, scored by code from the same checks |
| Assessment coverage | Pages and checks listed at the bottom | A coverage line at the top: % of checks that ran, pages, products, images, and which sections were not assessed |
| Marketplace readiness | Shown only if reports were uploaded | Its own section: scored from uploaded reports (share of active listings), otherwise "Not assessed" with what to upload |
| Pricing & competitive readiness | Price checks mixed into product listing | Its own section. Competitor prices are never estimated; the report points to Pricing Intelligence |
| High, medium and low priority issues | Findings grouped by category only | A "by priority" list (critical + high = high) |
| Improvement roadmap | Up to 5 AI top actions | A code-made roadmap: next 2 weeks, 30 days, 90 days |
| Recommended ElevanX services | Missing | Matched from the problems found, using the service list in the Business PRD (no prices shown) |
| Finding fields: ID, category, severity, description, evidence, source URL, business impact, recommended action, confidence, data limitations | ID, confidence level and data limitations were missing; rule findings had no confidence | Every finding shows an ID (F-01...), a basis (observed fact / AI interpretation / AI estimate from image), a confidence level (rule findings are "High (measured)"), data limitations, and the source URL in the PDF |
| Executive summary, limitations, audit date | Summary and limitations on the agency page | Also in the client portal, with the audit date and a Download PDF button |

### Product Intelligence and Listing

| Plan step | Status |
|---|---|
| 1. Read the SKU master (Excel/CSV) | Already built |
| 2. Identify missing information | Already built |
| 3. Classify products | Already built (Claude, marketplace category and product type) |
| 4. Identify attributes | Already built (only values written in the data) |
| 5. Research keywords | Built: backend keywords from the listing writer; Market Research works from uploaded search-term reports. No made-up search volumes |
| 6. Competitor products where evidence exists | Built in Market Research and Pricing from uploaded competitor sheets |
| 7. Recommend marketplace categories | Already built |
| 8. Prepare listing content | Already built |
| 9. Validate against marketplace-specific rules | **Changed:** Amazon and Flipkart now have separate templates (`src/lib/domain/marketplace-templates.ts`). Amazon: 200-character titles, banned characters, max 2 repeats of a word, backend keywords under 250 bytes. Flipkart: its own title limit, "key features", no backend keywords. Each rule is labelled as marketplace policy, Indian law (Legal Metrology declarations) or ElevanX guideline |
| 10. Export the completed catalogue | **Changed:** one CSV per marketplace, approved-only or the full catalogue with status, category, attributes, image brief and missing details |
| Status "Pending approval" | **Changed:** drafts are now labelled "Pending approval" |
| Never invent ingredients, claims or specs; send missing info back to the client | **Changed:** the fact guard already flagged invented numbers and claims. Now a button sends the brand a request in their portal listing every SKU's missing details, plus a fill-in sheet in their Documents. The brand answers in the portal |

### Database change in this PR

`supabase/migrations/20261212600000_tech_plan_gaps.sql` (and the 4-step copy `supabase/sql-editor/2026-12-12-tech-plan-gaps-4-steps.sql`):

- `audit_findings.data_limitations`
- `client_requests.raised_by`, `client_answer`, `answered_by`, `answered_at`, a staff insert rule, and `answer_client_request()` for the brand's answer

Safe to run twice. Tested on a local Postgres with row-level security tests.

## 6. Still open (not in this PR)

- **JavaScript-only websites:** if a site shows no products because it needs a browser to render, the report says so. A Playwright worker is the next step if this happens often.
- **Server-made PDF file:** today the PDF comes from the browser's print dialog. A server-generated PDF (for email attachments) can be added later.
- **Fully separate Amazon and Flipkart copy:** titles are separate; bullets and description are shared and checked against each template. Writing separate Flipkart key features would need a prompt change and doubles the AI cost.
- **Category-specific attribute sheets** (each marketplace category has its own required attributes): needs the official category templates from Seller Central and Seller Hub.

## Sources for marketplace rules

- Amazon product title requirements (200 characters, special characters, word repeats, effective January 2025): [Seller Central help](https://sellercentral.amazon.com/gp/help/external/GYTR6SYGFA5E3EQC), [Amazon.in announcement](https://sellercentral.amazon.in/seller-forums/discussions/t/6cae8579-d09f-484d-98ca-a2b057c175a2)
- Legal Metrology declarations for e-commerce listings in India: [summary of the listing rules](https://zoutons.com/news/flipkart-legal-metrology-listing-rules-2026)

Marketplace rules change. Check them in Seller Central and Seller Hub before relying on a limit, and update `marketplace-templates.ts` when they change.
