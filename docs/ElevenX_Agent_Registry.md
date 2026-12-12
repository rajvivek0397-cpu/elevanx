# ElevanX – Agent Registry

> Reference document 3 of 5 for **ElevanX – AI E-commerce Accelerator | Master Development**.
> Status as of 12 December 2026. The in-app registry lives in `src/lib/domain/agents.ts` and is shown on the **AI agents** page (`/agents`). Change an agent's status there only when it really runs end to end.
>
> Status labels: **Beta** = merged and runnable; **In PR** = open pull request; **Planned** = not started. No agent is marked *Live* yet: none has been run with paying clients.

## Summary

| # | Agent (plan name → app name) | Status | Route | AI model(s) | Main tables |
| --- | --- | --- | --- | --- | --- |
| 1 | Brand Health Audit | Beta | `/audits` | Haiku 5.5 extract, Opus 5.5 analyse | `audit_jobs` |
| 1a | ↳ Marketplace reports (sales leakage) | Beta | `/audits/marketplace` | none | `marketplace_report_uploads`, `marketplace_listings`, `marketplace_sales` |
| 1b | ↳ Launch readiness audit | Beta | `/audits` (type *launch*) | Opus 5.5 | `audit_jobs.launch_inputs` |
| 2 | Product Intelligence | Beta | `/intelligence` | Haiku 5.5 batches, Opus 5.5 summary | `product_intelligence_runs`, `product_intelligence_items` |
| 3 | Listing & Content Creation → *Content & Listing* | Beta | `/listings` | Haiku 5.5 (batched, cached) | `listing_content` |
| 4 | Product Creative Intelligence → *Creative Intelligence* | Beta | `/creatives` | Opus 5.5 vision + brief | `creative_images`, `creative_briefs` |
| 5 | Market & Competitor Research → *Market Research* | Beta | `/research` | Opus 5.5 + web search | `market_research_*`, `market_competitor_listings`, `market_keywords` |
| 6 | Pricing & Profitability → *Pricing & Market Intelligence* | Beta | `/pricing` | Opus 5.5 | `pricing_settings`, `pricing_costs`, `competitor_prices`, `pricing_reports` |
| 7 | Warehouse & Inventory → *Inventory & Warehouse* | Beta | `/inventory` | Opus 5.5 | `inventory_*` |
| 8a | Marketplace Performance (advertising part) → *Ads & Performance* | Beta | `/ads` | Opus 5.5 | `ads_*` |
| 8b | Marketplace Performance (sales, returns, account health) | Beta | `/performance` | Opus 5.5 | `marketplace_sales_daily`, `marketplace_health_checks`, `marketplace_performance_reports` |
| 9 | Client Onboarding agent | **In PR #28** | `/client-onboarding` | Opus 5.5 | `client_onboarding_profiles`, `brand_marketplace_accounts` |
| 10 | Sales Prospecting & Cold Email → *ElevanX Sales agent* | Beta | `/sales` | Opus 5.5 + web search | `sales_prospects`, `sales_emails`, `sales_activities` |
| 11 | Main AI Orchestrator | Planned | — | Haiku router / Opus planner | `agent_runs` (planned) |
| 12 | Marketplace Operations (listing and account operations) | Planned | — | — | `listings`, `integrations` (planned) |
| 13 | Returns & RTO Analyst | Planned (rates partly in 8b) | — | — | `returns` (planned) |

Shared outputs built on top of the agents: **Dashboard brand health overview** (`domain/brand-overview.ts`) and **Client report PDF** (`domain/client-report.ts`, `/brands/[id]/report`). Neither calls Claude; they read each agent's latest saved result.

Each entry below uses the same template so new agents can be added the same way.

---

## 1. Brand Health Audit — Beta

**Purpose.** Flagship product. Scores a brand's e-commerce health and finds sales leakage. First sellable service and lead-generation tool.

**Audit types.** `basic` (website only), `advanced` (website + catalogue price checks + marketplace report leakage), `launch` (no website: checklist-driven readiness).

**Inputs.** Brand profile, website URL, product catalogue (advanced), uploaded marketplace reports (leakage), launch checklist (launch).

**Pipeline** (`src/lib/audit-engine/`):
1. *Collect* (`collect.ts`, `safe-fetch.ts`): home page, up to 3 product pages, Shopify `/products.json` if present, up to 4 product images; SSRF-safe.
2. *Measure* (`domain/audit-pricing.ts`, `domain/marketplace-leakage.ts`): price vs MRP vs catalogue; leakage ₹/30 days from suppressed, inactive, out-of-stock, lost buy box, price errors and unlisted SKUs.
3. *Extract* (Haiku 5.5): observations from pages and images.
4. *Analyse* (Opus 5.5): fixed JSON report validated by Zod (`validation/audit-report.ts`).
5. Runs in the background via `after()`; stale after 7 minutes, retryable.

**Outputs.** Scores /100 for Website & UX, Product content, Image quality, Pricing strategy, Marketplace readiness (or *Not assessed*); top fixes; sales-leakage signals; printable PDF. Launch audit: five readiness areas, blockers, where to launch first, phased plan, profit per marketplace.

**Guardrails.** Never estimates lost sales without traffic/order data. Typical cost US$0.20–0.40 per audit.

**Code.** `audit-engine/*`, `actions/audits.ts`, `actions/marketplace-reports.ts`, `domain/launch-readiness.ts`, `domain/marketplace-report.ts`.

---

## 2. Product Intelligence — Beta

**Purpose.** Analyse a brand's 100–250 (up to 500) SKU sheet and find what's missing.

**Inputs.** Product master `.xlsx`/`.csv`; columns matched automatically (*Seller SKU*, *Product Name*, *Bullet Point 1*, *Image URL 1*, *HSN Code*, *GST %*…); header row may sit below title rows; only SKU and title required.

**Rule half** (free, instant): completeness and readiness score per SKU (0–100), missing attributes, listing problems with suggested fixes (titles, content, images, price vs MRP, HSN, GST, barcodes, duplicates). Does not change the product catalogue.

**AI half.** Haiku 5.5 categorises SKUs into marketplace categories in batches of 20 (prompt caching); Opus 5.5 writes catalogue opportunities and next steps from the computed numbers. Unchanged products reuse earlier AI results (`content_hash`). Browser-driven; *Continue AI analysis* resumes. ≈ ₹20 per 250 SKUs.

**Feeds.** Listing & Content, Pricing, Creative Intelligence, Launch readiness audit, Client onboarding.

**Code.** `domain/product-intelligence.ts`, `ai/product-intelligence.ts`, `services|actions/product-intelligence.ts`.

---

## 3. Content & Listing — Beta

**Purpose.** Marketplace-ready copy for Amazon and Flipkart.

**Inputs.** A Product Intelligence run (product facts only).

**Outputs per SKU.** Amazon and Flipkart title, 5 bullet points, description, backend search terms, A+ content brief, and a list of details the brand still needs to supply.

**Rule half.** Facts whitelist for Claude, marketplace style checks, a guard that flags numbers or claims not in the product data, CSV export.

**AI half.** Haiku 5.5, batched, prompt caching; `PROMPT_VERSION = lc-v1`; reuse when `facts_hash` unchanged.

**Human in the loop.** Each SKU is reviewed, edited and **approved** (`approved_by`, `approved_at`) before export. Nothing is published to a marketplace.

**Code.** `domain/listing-content.ts`, `ai/listing-content.ts`, `/listings/[runId]/[itemId]`.

---

## 4. Creative Intelligence — Beta

**Purpose.** Check product images against Amazon.in and Flipkart rules and brief the photographer/designer.

**Inputs.** Uploaded images, or downloaded from image links in the analysed SKU sheet.

**Rule half.** Measured from pixels with `sharp`: format, dimensions, zoom eligibility, file size, transparency, white-background purity of the main image, product fill ratio. Missing angles per product type (home & kitchen, clothing, footwear, accessories, beauty, electronics). Pass/warning/fail decided in code.

**AI half.** Opus 5.5 vision: shot type; added text, watermarks, badges, borders, collages, props, mock-ups, quality issues. Opus 5.5 brief per SKU: fixes, shot list with setup and on-image text (facts only), final image order. Without Claude the team can set shot types by hand.

**Storage.** Original files are not kept: only measurements, a preview and a reduced review copy.

**Not yet.** Generating images (use an external image service later).

**Code.** `domain/creative-intelligence.ts`, `images/inspect.ts`, `ai/creative-intelligence.ts`.

---

## 5. Market Research — Beta

**Purpose.** Category demand and competing listings on the brand's target marketplaces (Amazon.in, Flipkart, Myntra, AJIO, Nykaa, Meesho, JioMart, FirstCry, Blinkit, Zepto, Swiggy Instamart and more).

**Inputs.** Research brief (product focus, marketplaces, price range, known competitors); optional competitor listing exports (Helium 10 Black Box/X-Ray, Jungle Scout, template) and search term files (Brand Analytics, SQP, Helium 10 Magnet/Cerebro); catalogue prices; Pricing competitor prices; Ads search terms.

**Rule half.** Price bands, discounts, ratings, reviews, top-3 share, brand price position per marketplace, competitor shortlist, search demand.

**AI half.** Opus 5.5 with optional **web search** (every source linked). Landscape summary, competitor shortlist, opportunity notes, each labelled *from your data*, *web source* or *AI estimate*.

**Code.** `domain/market-research.ts`, `ai/market-research.ts`.

---

## 6. Pricing & Market Intelligence — Beta

**Purpose.** Profit and margin per SKU after marketplace fees and GST; recommended selling price; competitive positioning.

**Inputs.** Product Intelligence run, unit/packaging/other costs per SKU, competitor prices (typed or CSV, no scraping), editable fee tables at `/pricing/fees`.

**Rule half.** Amazon and Flipkart fee tables (commission by category keyword and price slab, closing/fixed, collection, shipping, GST), marked *assumed until checked*; margin calculator per SKU and marketplace; recommended price against target margin and competitor median.

**AI half.** Opus 5.5 positioning report; never calculates a price itself.

**Code.** `domain/pricing.ts`, `domain/pricing-sheet.ts`, `ai/pricing.ts`.

---

## 7. Inventory & Warehouse — Beta

**Purpose.** Stock health across Amazon FBA, Flipkart and own warehouse.

**Inputs.** Stock reports and sales history (Excel/CSV, no live connection); per-brand settings (lead time, MOQ, cover targets).

**Rule half.** Stock by place, ageing buckets, simple demand forecast, days of cover, stock-out dates and alerts, reorder quantities, what to send to FBA/Flipkart, reconciliation (book vs counted, SKUs missing from reports).

**AI half.** Opus 5.5 summary and action list.

**Code.** `domain/inventory.ts`, `domain/inventory-sheet.ts`, `ai/inventory.ts`.

---

## 8a. Ads & Performance — Beta

**Purpose.** Advertising efficiency on Amazon Sponsored Products and Flipkart Ads.

**Inputs.** Campaign, advertised product and search term reports; total sales per SKU for TACoS; per-brand target ACoS.

**Rule half.** Spend, ad sales, ACoS, ROAS, TACoS, CTR, CPC, conversion per marketplace, campaign and SKU; wasted spend; search terms to negate, bid down, or scale as exact keywords.

**AI half.** Opus 5.5 recommendations and budget plan. No changes are made in ad accounts.

**Code.** `domain/ads.ts`, `domain/ads-sheet.ts`, `ai/ads.ts`.

---

## 8b. Marketplace Performance — Beta

**Purpose.** How each brand sells over time on Amazon and Flipkart.

**Inputs.** The same sales/order reports uploaded under Marketplace reports (kept month after month); account health typed in by the team.

**Rule half.** Sales and units per 30 days vs previous period, per marketplace and SKU; weekly chart; sessions, conversion and buy box (Amazon Business Report); cancellation and return rates; growing, declining and stopped SKUs; account health (ODR, cancellation, late dispatch, AHR) against marketplace limits.

**AI half.** Opus 5.5 performance review with this week's actions. Headline figures feed the dashboard and client report.

**Code.** `domain/marketplace-performance.ts`, `ai/marketplace-performance.ts`.

---

## 9. Client Onboarding agent — In PR #28

**Purpose.** One checklist of everything ElevanX needs from a new brand, a request to the client for what's missing, and workspace set-up.

**Checklist.** Company & brand details (legal name, GSTIN checked, business type, trademark, brand story, target customer, fulfilment, contacts, target marketplaces); SKU master; product photos; descriptions; marketplace accounts (seller ID, status, who manages, team access, **no passwords**); marketplace reports; costs and margins; inventory and sales; workspace. Items tick themselves from existing uploads; any item can be marked *not needed*.

**Actions.** *Set up workspace*: creates one onboarding task per open item (never repeated), saves target marketplaces (shared with Market Research), moves the brand to *In progress*. *Write request to client* (Opus 5.5): email + WhatsApp message + team next steps; never sent automatically.

**Tables.** `client_onboarding_profiles`, `brand_marketplace_accounts`.

---

## 10. ElevanX Sales agent — Beta

**Route.** `/sales` (sidebar: Sales pipeline). Merged in PR #27.

**Purpose.** Find brands that don't sell online yet and win them.

**Flow.** (1) Find brands: manual, Excel/CSV import, or Claude web search by category and region (shown as estimates with sources; team ticks which to add). (2) Check and audit: reads the website with the audit engine, works out online presence (shop, marketplace and social links), writes a personalised audit. (3) Draft emails: cold email + up to 3 follow-ups referencing the audit. (4) CRM: stages new → researched → contacted → replied → meeting → proposal → won/lost; follow-ups due list; notes, calls, meetings; *won* → create brand.

**Guardrail.** **Nothing is sent automatically**; the team sends from their own email and presses *I sent it*.

**Tables.** `sales_prospects`, `sales_emails`, `sales_activities`.

---

## 11. Main AI Orchestrator — Planned

Responsibilities from the plan: understand requests, pick the right agent(s), share brand context, coordinate multi-agent work, keep client-specific context, generate reports, ask for approval before important actions. Proposed design in `ElevenX_AI_Architecture.md` §9.

## 12. Marketplace Operations — Planned

Listing creation and account operations on marketplaces (bulk upload files first, then SP-API / Seller Hub). Always behind an approval gate.

## 13. Returns & RTO Analyst — Planned

Dedicated returns/RTO report upload, reasons analysis, RTO by pincode/courier. Today only cancellation and return rates from order reports exist (8b).

---

## Adding a new agent (checklist)

1. Migration in `supabase/migrations/` + SQL Editor version in `supabase/sql-editor/` + RLS test in `supabase/tests/`.
2. `domain/<agent>.ts` (pure rules, unit tests), `ai/<agent>.ts` (schema + prompt, `PROMPT_VERSION`), `services/` + `actions/` + `validation/`.
3. Pages under `app/(admin)/<route>/`, a sidebar item, a probe in `services/schema.ts`, table types in `types/database.ts`.
4. Entry in `src/lib/domain/agents.ts` with honest status, plus its headline in the brand overview and client report if relevant.
5. Update this registry and the Database Schema document.
