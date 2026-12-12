# ElevanX – Business Product Requirements Document (PRD)

> Reference document 1 of 5 for the **ElevanX – AI E-commerce Accelerator | Master Development** project.
> Companion documents: `ElevenX_AI_Architecture.md`, `ElevenX_Agent_Registry.md`, `ElevenX_Database_Schema.md`, `ElevenX_Development_Roadmap.md`.
>
> **Spelling:** the business plan was first written as "ElevenX"; the brand identity chosen during setup is **ElevanX**, which is what the app, repository (`rajvivek0397-cpu/elevanx`) and these documents use. File names keep the "ElevenX_" prefix as requested.
>
> **Status as of 12 December 2026.** Status labels used throughout: **Built (beta)** = merged to `main` and runnable; **In PR** = written and tested on an open pull request, not merged; **Planned** = not started.

---

## 1. Vision

ElevanX is **an AI-powered e-commerce operating company that delivers agency-level services without a large team**. It is not "an agency that happens to use AI".

- Manage **3–5 brands** at first, then **20–30 brands** without growing headcount in proportion.
- Positioning line: **"ElevanX – Your AI-powered E-commerce Growth Partner."**
- Promise: *One platform. One partner. Complete e-commerce lifecycle.*

## 2. Confirmed direction (the three founding decisions)

| Decision | Choice |
| --- | --- |
| What ElevanX becomes | **Hybrid.** ElevanX runs the AI agents and delivers services; each client gets a private dashboard; brands may later run selected agents themselves. |
| Target market | **India first** (Amazon.in, Flipkart, Shopify and Indian marketplaces), with the architecture ready for global marketplaces later. |
| Launch approach | Build the first agents **while onboarding 2–3 paying pilot clients**; sell services early, learn from real data. |

Multi-client (multi-tenant) from day one, even with two brands, so nothing has to be rebuilt when moving from 3 clients to 30.

## 3. Target customers

- Brands entering e-commerce for the first time (no website, no listings).
- Small and medium Indian D2C and retail brands.
- Brands managing roughly **100–250 SKUs**.
- Brands already selling online but struggling with marketplace performance.

## 4. Users

| User | Today | Later |
| --- | --- | --- |
| **ElevanX team** (owner, admin, member, viewer roles) | Uses the **Admin Portal** for everything: brands, catalogues, uploads, running agents, reviewing and approving output, client reports, sales pipeline. | Same, plus API cost tracking per client and n8n automations. |
| **Client brand users** | No login yet. They receive the branded client report PDF and messages the team sends. | **Client Portal**: view reports and recommendations, upload documents, submit requests, approve deliverables; later run selected agents. |
| **Prospects** | Researched and audited inside the Sales pipeline (built). | Self-serve basic audit as a lead magnet on the public site. |

## 5. Product structure (three layers)

1. **Intelligence**: the flagship **Brand Health Audit**. A brand gives its website (and optionally catalogue and marketplace reports) and gets an e-commerce health report: listing gaps, weak images, pricing problems, competitor threats, marketplace opportunities and sales leakage.
2. **Execution**: specialist agents that share one brand database (product, content, creative, pricing, market, inventory, ads, marketplace performance). They are capabilities of one system, not independent chatbots.
3. **Business operations**: client onboarding, prospecting and cold email, the brand performance dashboard, and client reporting.

## 6. Feature requirements and status

### 6.1 Platform foundation

| Requirement | Status | Where |
| --- | --- | --- |
| Email sign-up / login, workspace (organization) creation | Built | `/login`, `/signup`, `/onboarding` |
| Multi-tenant data isolation with Row Level Security on every table | Built | `supabase/migrations/*` + RLS tests in `supabase/tests/` |
| Roles: owner, admin, member (edit), viewer (read-only) | Built | `organization_members.role` |
| Brand management: add, edit, delete (owner/admin), onboarding status, profile with tasks and audits | Built | `/brands` |
| Product catalogue: add/edit/delete, search by SKU, filter by brand and category, MRP and selling price in ₹, CSV import with dry-run preview and duplicate detection | Built | `/products` |
| Admin dashboard: live counts, recent activity, charts, per-brand **health overview** | Built | `/dashboard` |
| Append-only activity log | Built | `activity_log` |
| **Branded client report PDF** per brand, pulling the latest findings of every agent | Built | `/brands/[id]/report`, `/reports` |
| Public marketing homepage | Built | `/` |
| "Run the database update" notice instead of a crash when a migration is missing | Built | `src/lib/services/schema.ts` |
| Invite teammates / change roles in the app | Planned | Memberships are created only when a workspace is set up |
| Client Portal (client logins, approvals, requests) | Planned | |
| API cost tracking per client (`usage_logs`) | Planned | Model name is stored per run today; token counts are not |
| Subscriptions / service packages per client | Planned | |

### 6.2 Agents (summary; full detail in the Agent Registry)

| # | Agent | Status | Route |
| --- | --- | --- | --- |
| 1 | Brand Health Audit (basic, advanced, launch readiness) + Marketplace reports | Built (beta) | `/audits`, `/audits/marketplace` |
| 2 | Product Intelligence | Built (beta) | `/intelligence` |
| 3 | Listing & Content | Built (beta) | `/listings` |
| 4 | Creative Intelligence | Built (beta) | `/creatives` |
| 5 | Market Research | Built (beta) | `/research` |
| 6 | Pricing & Market Intelligence | Built (beta) | `/pricing` |
| 7 | Inventory & Warehouse | Built (beta) | `/inventory` |
| 8 | Ads & Performance | Built (beta) | `/ads` |
| 9 | Marketplace Performance | Built (beta) | `/performance` |
| 10 | ElevanX Sales agent (prospecting, audit, cold email drafts, CRM) | Built (beta) | `/sales` |
| 11 | Client Onboarding agent | In PR #28 | `/client-onboarding` |
| 12 | Main AI Orchestrator | Planned | |
| 13 | Marketplace Operations (listing and account operations, live publishing) | Planned | |

### 6.3 Flagship: Brand Health Audit

- **Basic audit**: website URL only. Intended as the lead-generation tool.
- **Advanced audit**: website + catalogue (+ uploaded Amazon/Flipkart reports for sales leakage in ₹). Intended as the paid service.
- **Launch readiness audit**: for brands with no website and no listings; checklist + catalogue + pricing → readiness scores, blockers, where to launch first, phased plan.
- Five scored areas out of 100: Website & UX, Product content, Image quality, Pricing strategy, Marketplace readiness. Areas the evidence can't support are shown as *Not assessed*.
- **Sales leakage is only quantified from the brand's own sales data.** A website URL alone never produces a lost-sales or RTO figure.

## 7. Business rules (non-negotiable)

1. **Never fabricate** sales, competitor, inventory or financial data. Every output distinguishes **verified findings**, **estimates** and **assumptions** (e.g. market research marks each note as *from your data*, *web source* or *AI estimate*; fee tables are marked *assumed until checked*).
2. **Numbers come from code, not AI.** Profit, margin, fees, stock, forecasts, ACoS, percentage changes and leakage are plain TypeScript. Claude interprets the numbers and recommends actions.
3. **Human approval before anything goes out or goes live.** Content is approved per SKU before export; cold emails and client requests are drafts the team sends themselves; no agent changes live listings, prices or inventory.
4. **Brand data is isolated.** One brand/organization can never see another's data; enforced in the database (RLS), not just the UI.
5. **No marketplace passwords** are stored (the onboarding agent refuses passwords, OTPs and secrets at form and database level).
6. **Start with Excel/CSV uploads** using defined templates; direct marketplace APIs come after paying clients.
7. **Every AI step is optional.** Without `ANTHROPIC_API_KEY`, the rule-based half of every agent still works.

## 8. Data inputs (upload-first)

| File uploaded | Agent that reads it | Status |
| --- | --- | --- |
| Product master / SKU sheet (Excel, CSV) | Product Intelligence (then Listing, Pricing, Creative, Launch audit) | Built |
| Amazon/Flipkart listing reports | Marketplace reports → Brand Health Audit | Built |
| Amazon Business Report, Flipkart sales/order reports | Marketplace reports, Marketplace Performance | Built |
| FBA, Flipkart and own-warehouse stock + sales history | Inventory & Warehouse | Built |
| Amazon Sponsored Products / Flipkart Ads reports | Ads & Performance | Built |
| Competitor price sheet | Pricing & Market Intelligence | Built |
| Competitor listing exports (Helium 10, Jungle Scout, template), search term reports | Market Research | Built |
| Product images (upload or links in SKU sheet) | Creative Intelligence | Built |
| Prospect lists (Excel/CSV) | Sales agent | Built |
| Returns / RTO reports (dedicated) | Returns & RTO analysis | Planned (return and cancellation rates come from order reports today) |

Sample Steelnest files for every upload are in the project's `sample-data/` folder.

## 9. Commercial model (proposed starting prices, to be tested)

| Service | Suggested starting price | Delivered by |
| --- | --- | --- |
| E-commerce health audit | ₹2,999–₹4,999 | Brand Health Audit |
| Marketplace launch package | ₹15,000–₹30,000 | Launch readiness audit, Product Intelligence, Listing, Creative, Pricing |
| 100–250 SKU listing optimisation | ₹10,000–₹20,000 | Product Intelligence, Listing & Content, Creative |
| Monthly marketplace management | ₹20,000–₹40,000 | Inventory, Ads, Marketplace Performance, client report |
| Advanced analytics and growth management | Custom | All agents + client report |

These are hypotheses for Indian SMB brands, not established market rates.

**Customer journey sold:** brand wants to go online → ElevanX audits it → Product Intelligence analyses the catalogue → Content and Creative prepare listings → Pricing recommends prices → launch → Inventory monitors stock → Performance tracks growth and recommends improvements.

## 10. Cost guardrails

- Initial experimentation budget: **₹5,000–₹10,000** (excluding time and existing subscriptions).
- One Claude Pro subscription for development (Claude Code). Claude API is pay-as-you-go (minimum US$5 credit).
- Supabase and Vercel free tiers during development; n8n deferred until there are recurring processes worth automating.
- Cheap model (Claude Haiku 5.5) for extraction, categorisation and routine copy; strong model (Claude Opus 5.5) for analysis and reports.
- Process SKUs in batches, reuse stored results (content hashes), use prompt caching.
- Measured costs so far: a Brand Health Audit ≈ US$0.20–0.40; a 250-SKU Product Intelligence AI run ≈ ₹20 (estimates).

## 11. Success criteria (acceptance before moving on)

| Test | Target |
| --- | --- |
| Website URL validation | 100% of test cases handled safely (SSRF-safe fetcher is built) |
| Product extraction | ≥ 90% precision on supported test pages (benchmark against a hand-checked set: not yet done) |
| Audit findings | Every finding has traceable evidence |
| Unsupported claims | Zero fabricated business metrics |
| PDF report | Generated successfully (built) |
| Client data separation | All cross-tenant access tests denied (RLS test suite per module: built) |
| Agent execution | Runs recorded with errors and token usage (errors and model recorded; **token usage not yet recorded**) |

## 12. Out of scope for now

- Automatic sending of emails or messages.
- Live publishing to marketplaces, price or stock changes.
- Direct marketplace API integrations (SP-API, Flipkart Seller Hub, Walmart, eBay, Shopify).
- Self-serve AI agents for clients.
- Own image-generation infrastructure (use an external service when needed).
