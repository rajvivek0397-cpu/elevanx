# ElevanX

AI e-commerce accelerator for Indian D2C and retail brands. This repository holds the **ElevanX admin portal**: the internal app the ElevanX team uses to onboard brands, manage product catalogues and track audits.

## What's in this milestone

| Module | What it does |
| --- | --- |
| **Dashboard** | Onboarded brands, registered SKUs, pending onboarding, completed audits, pending tasks, recent activity, and two charts. Every number is a live count from the workspace. |
| **Brands** | Add and edit brands (name, website, category, country, contact), change onboarding status, view the brand profile with tasks and audits. |
| **Product catalogue** | Add, edit and delete products; search by SKU; filter by category and brand; MRP and selling price in ₹ with discount. CSV upload with a dry-run preview that flags invalid rows and duplicate SKUs (inside the file and already in the catalogue). |
| **Product intelligence** (beta) | Upload a brand's SKU sheet (Excel or CSV, up to 500 SKUs). Plain-code checks score every SKU, list missing attributes and flag listing problems (titles, content, images, price vs MRP, HSN, GST, barcodes, duplicates). An optional AI step uses Claude to map marketplace categories and write catalogue opportunities. Results are saved per brand. |
| **Inventory & warehouse** (beta) | Upload Amazon FBA, Flipkart and own-warehouse stock reports plus sales history (Excel or CSV, no live marketplace connection). Plain code works out stock by place, stock ageing, a simple demand forecast, days of cover, stock-out alerts, reorder quantities, what to send to FBA or Flipkart, and warehouse count differences. Claude writes the summary and action list. Sample Steelnest files: `steelnest-sample-*.csv`. |
| **Ads & performance** (beta) | Upload Amazon Sponsored Products and Flipkart Ads reports (campaign, advertised product, search term) plus a total sales file per SKU (Excel or CSV, no live ad account connection). Plain code works out spend, ad sales, ACoS, ROAS, TACoS, CTR, CPC and conversion per marketplace, campaign and SKU, the wasted spend, and the search terms to add as negatives, bid down, or scale as exact keywords, using each brand's target ACoS. Claude writes the recommendations and budget plan. Sample Steelnest files: `steelnest-sample-amazon-*-report.csv`, `steelnest-sample-flipkart-ads-fsn-report.csv`, `steelnest-sample-flipkart-sales-report.csv`. |
| **Marketplace performance** (beta) | How each brand sells on Amazon and Flipkart over time, from the same sales reports uploaded under Brand audits → Marketplace reports (no second upload). Sales reports are now kept month after month. Plain code works out sales and units per 30 days against the period before, per marketplace and SKU, a weekly sales chart, sessions, conversion and buy box from the Amazon Business Report, cancellation and return rates from order reports, and growing, declining and stopped SKUs. The team types in ratings and account health (order defect, cancellation, late dispatch, Account Health Rating), checked against the marketplace limits. Claude writes the performance review and actions. Headline numbers feed the dashboard and the client report. Sample Steelnest files: `steelnest-sample-amazon-orders-90-days.csv`, `steelnest-sample-flipkart-orders-90-days.csv`, `steelnest-sample-amazon-business-report-october.csv`, `steelnest-sample-amazon-business-report-november.csv`. |
| **Returns & RTO** (beta) | Why products come back, with customer returns (delivered, then sent back) and RTO (never delivered) kept apart. Orders and order lines come from the same Amazon and Flipkart orders reports uploaded under Brand audits → Marketplace reports (no second upload; payment method, pincode and courier are used when the report has them). The Amazon returns report and the Flipkart returns report (RTO there is a "courier return") are uploaded in the same place. Plain code works out customer return and RTO rates by SKU, marketplace, COD vs prepaid, pincode and courier, the reasons, and the money lost (shipping both ways plus damaged or defective stock, at assumptions shown on the page). Claude writes the fixes. The command centre shows each brand's return and RTO rate, and clients see it all in their portal. Samples: `tests/fixtures/steelnest-sample-amazon-returns-report.csv`, `steelnest-sample-flipkart-returns-report.csv` and the 90-day orders files. Database update: `supabase/sql-editor/2026-12-12-returns-rto-4-steps.sql`. |
| **Market research** (beta) | Category demand and competing listings for a brand's target marketplaces (Amazon.in, Flipkart, Myntra, AJIO, Nykaa, Meesho, JioMart, FirstCry, Blinkit, Zepto, Swiggy Instamart and more). The team fills in a research brief (product focus, marketplaces, price range, known competitors). Optional uploads: competitor listing exports (Helium 10 Black Box / X-Ray, Jungle Scout, or a filled-in template) and search term files (Amazon Brand Analytics, Search Query Performance, Helium 10 Magnet / Cerebro). Catalogue prices, the Pricing agent's competitor prices and ad search terms are used too. Plain code works out price bands, discounts, ratings, reviews, top-3 share and the brand's price position per marketplace, the competitor shortlist and search demand. Claude can search the web (every source linked) and writes the landscape summary, competitor shortlist and opportunity notes, each marked as from the data, a web source, or an AI estimate. Feeds the client report. Sample Steelnest files: `steelnest-sample-amazon-competitor-listings.csv`, `steelnest-sample-amazon-search-terms.csv`. |
| **Creative intelligence** (beta) | Checks each SKU's product images against the Amazon.in and Flipkart image rules. Upload images (or download them from the image links in the analysed SKU sheet). Plain code measures format, pixel size, zoom, file size, transparency, how white the main image background is and how much of the frame the product fills. Claude looks at every image and says what kind of shot it is and whether it has added text, watermarks, badges, borders, collages, props, mock-ups or quality problems; the pass / warning / fail is decided in code from those answers. Missing angles are listed per product type (home and kitchen, clothing, footwear, accessories, beauty, electronics); without Claude the team can set each image's shot type by hand. Claude writes a creative brief per SKU: fixes for current images, a shot list with setup and on-image text (only facts from the product details), and the final image order. Original files are not kept: only the measurements, a preview and a reduced copy for Claude. Sample Steelnest test images: `tests/fixtures/creative/`. |
| **Client onboarding** (beta) | One checklist per new brand of everything ElevanX needs: company and brand details (legal name, GSTIN, trademark, brand story, target customer, extra contacts), SKU master, product photos and descriptions, marketplace accounts, marketplace reports, unit costs and stock. Most items tick themselves from data already uploaded for the other agents (no second upload). Marketplace accounts hold seller IDs, status, who manages each account and whether ElevanX has user access; passwords and OTPs are refused. Claude writes the email and WhatsApp message asking the client for exactly what is missing (nothing is sent automatically). *Set up workspace* adds an onboarding task for every gap, saves the brand's marketplaces for the other agents and moves the brand to In progress. |
| **AI agents** | The nine agents, each marked *Beta*, *In development* or *Planned*, with an Open button for every agent that can be run. |
| **Command centre and client portal** (beta) | Two portals. Agency staff get the *Command centre*: every brand with its plan and fee, client logins, open client requests, items waiting for client approval, open tasks and Claude API spend this month (estimated per call from token counts, by brand and by agent, with an optional AI budget per brand). Each brand can have its own client logins: invite an email from the brand's *Client portal* page; that person signs up with it and, after confirming the email, lands in `/portal`, where they only ever see their own brand (enforced by Row Level Security on `brand_id`, not just the screens). Clients see their overview, catalogue and listing progress, sales and profitability, inventory, returns and RTO (with the Returns & RTO agent's recommendations), AI recommendations, and approvals and reports; they can upload documents, send requests and approve or send back deliverables. Self-service agent runs for clients come later. Database update: `supabase/sql-editor/2026-12-12-client-portal-4-steps.sql`. |
| **Sales pipeline** (beta) | The ElevanX Sales agent. Prospects are typed in, imported from Excel or CSV (only a Company column is needed; sample: `tests/fixtures/sales-sample-prospects.csv`), or suggested by Claude's web research (brands that don't seem to sell online yet, each marked as an estimate with its sources). For each prospect, ElevanX checks the website for a shop, marketplace and social links (the same page reader as the Brand Health Audit), then writes a personalised audit with the audit engine. Claude drafts a cold email and up to three follow-ups from the audit; the team edits them, copies them or opens them in their own email app, and presses *I sent it*, which schedules the next follow-up. Nothing is sent or scraped automatically. Stages (new to won or lost), follow-up dates, a history of notes, calls and emails, and a button that adds a won prospect as a brand. Database update: `supabase/sql-editor/2026-12-12-sales-agent-4-steps.sql`. |
| **Brand audits** | The Website Audit agent (beta, formerly Brand Health Audit). Pick a brand, confirm its website, choose a *basic* (website only) or *advanced* (website + catalogue) audit and run it. A bounded crawler reads robots.txt (and obeys it), the sitemap, the home page and up to 11 product, category, policy, contact, about and FAQ pages, checks up to 15 internal links and measures up to 4 product photos. 26 rule checks in code (titles, descriptions, H1, alt text, sitemap, noindex, prices, photo count and size, descriptions, product structured data, price above MRP, catalogue price match, mobile viewport, broken links, search, add to cart, stock, contact options, return / shipping / privacy / terms pages, HTTPS, response time, server errors, insecure content) each pass, warn, fail, or are marked *not checked* when the data wasn't there (never counted as a fail). Claude then explains only those measured results in business language and may add a few observations, each kept only if its quote is really on a crawled page. Code scores six categories (SEO 20%, product listing 25%, user experience 20%, conversion 15%, trust 10%, technical 10%) and the overall score. The audit runs on the server with a progress bar (crawling, rule checks, AI, scoring, saving), so the browser can be closed. A finished audit waits for staff review: edit or hide findings, then *Approve for client*; only then does the brand's client portal show it. Pages read, findings and scores are stored in `crawl_pages`, `audit_findings` and `audit_scores`. JSON endpoints: `POST /api/audits`, `GET /api/audits/:id`, `GET /api/audits/:id/report`, `POST /api/audits/:id/approve`. Plain HTTP and an HTML parser, no headless browser, so pages built entirely by JavaScript are marked *not checked*. Database update: `supabase/sql-editor/2026-12-12-website-audit-4-steps.sql`. |
| **Marketplace reports** (beta) | Under Brand audits. Upload a brand's Amazon and Flipkart seller reports (All/Active Listings, suppressed listings, Flipkart listings export; Amazon Business Report, Flipkart sales or orders report) as Excel, CSV or tab-separated .txt. Plain code finds suppressed, inactive and out of stock listings, lost buy box, prices below the price list or above MRP, and catalogue SKUs not listed, and values them in rupees per month from the brand's own sales. The Brand Health Audit includes these figures in its sales leakage section. Sample Steelnest files: `steelnest-sample-amazon-*.csv`, `steelnest-sample-flipkart-listings.csv`, `steelnest-sample-flipkart-orders.csv`. |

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
- **The Anthropic API key stays on the server.** It is read only in `src/lib/audit-engine/config.ts` (a `server-only` module) and never reaches the browser.
- **Audit fetches are locked to the public web.** Every URL and redirect hop is resolved and refused if it points at a private, loopback or cloud-metadata address or a non-standard port; pages and images are size- and time-capped.
- **CSV rows are re-validated on the server** before anything is written; the browser preview is only a convenience.

## Getting started

1. **Create a Supabase project** (or use an existing one).
2. **Apply the schema.** Either paste each file in `supabase/migrations/` into the Supabase SQL editor, oldest first (if the editor says *Only singular query allowed*, use the one-statement version in `supabase/sql-editor/` instead), or link the CLI and push:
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

## Brand Health Audit agent

How a run works (`src/lib/audit-engine/`):

1. **Collect** (`collect.ts`): fetches the home page, up to three product pages, the public Shopify product feed (`/products.json`) when the store has one, and up to four product images.
2. **Measure** (`domain/audit-pricing.ts`): plain code compares website prices and MRPs with each catalogue SKU (advanced audits), flags prices above MRP and works out discount ranges. The AI never does arithmetic.
3. **Extract** (`analyze.ts`): a fast, low-cost model (Claude Haiku 5.5) looks at the images and pages and writes down observations.
4. **Analyse** (`analyze.ts`): the stronger model (Claude Opus 5.5) reads the observations and the measured facts and returns a report in a fixed JSON shape, validated with Zod before it is stored. Areas the evidence cannot support are marked *Not assessed*, and lost sales are never estimated without traffic and order data.

The run starts from a Server Action and continues after the response with Next.js `after()`, within the page's 5-minute `maxDuration`. A run that has not finished after 7 minutes shows as stopped and can be retried. A typical audit costs roughly US$0.20–0.40 in API usage.

**Launch readiness audit** (`audit-engine/launch.ts`) is the third type, for brands with no website and no listings. The admin answers a short checklist (GST, trademark, licences, barcodes, photos, packaging labels, fulfilment, target marketplaces). The engine adds the brand's latest Product Intelligence analysis (or its catalogue) and, where SKU costs exist, profit per marketplace from the Pricing Intelligence fee settings, all in plain code (`domain/launch-readiness.ts`). Claude Opus 5.5 then scores five readiness areas and writes the blockers, where to launch first, and a phased launch plan.

**Setup:** create an API key in the [Anthropic Console](https://console.anthropic.com) (the minimum credit purchase is US$5), then set `ANTHROPIC_API_KEY` in `.env.local` locally, or in your host's environment variables (on Vercel: Project → Settings → Environment Variables), and redeploy. Apply the new migration (`supabase/migrations/20261211000000_brand_health_audit_results.sql`) the same way as the first one.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` / `npm run typecheck` | ESLint and TypeScript |
| `npm test` | Unit tests (CSV analysis, validation, metrics, audit engine, product intelligence checks and AI request shape) |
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
