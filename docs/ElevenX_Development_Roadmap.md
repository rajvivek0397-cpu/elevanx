# ElevanX – Development Roadmap

> Reference document 5 of 5 for **ElevanX – AI E-commerce Accelerator | Master Development**.
> Status as of 12 December 2026. ✅ = merged to `main` · 🔄 = open pull request · ⏳ = planned.
> The original plan was an 8-week target; it is a development target, not a delivery promise. Marketplace integrations and reliable data pipelines will take longer than prototypes.

---

## 1. Where we are

The **foundation and all nine specialist agents are built and in beta**, ahead of the original plan's sequence. The Sales agent is merged (PR #27); the Client Onboarding agent is in open PR #28. What's missing is mostly **around** the agents: the orchestrator, the client portal, cost tracking, real pilot validation and marketplace integrations.

## 2. Plan vs. actual

| Plan week | Planned scope | Status | Delivered (PR) |
| --- | --- | --- | --- |
| 1 – Foundation | Next.js + Supabase, login, brand registration, master SKU database, separate client workspaces | ✅ | #1 admin portal (dashboard, brands, catalogue, CSV import, agents page, audit workspace); #2 redesign + marketing homepage; #3 brand delete; #6–#7 "run the database update" notice and SQL Editor-friendly updates; #10 agents page links |
| 2 – Brand Health Audit | URL input, product extraction, image/content checks, competitor discovery, SEO and marketplace readiness, downloadable report | ✅ (competitor discovery lives in Market Research) | #4 audit agent; #13 launch readiness audit; #16 Amazon/Flipkart report upload + sales leakage; #20–#22 upload fixes |
| 3 – Product Intelligence | Upload 100–250 SKUs, extract, missing attributes, categorise, opportunities | ✅ | #5 Product Intelligence; #7 step-by-step SQL update |
| 4 – Content & Creative | Titles, 5 bullets, descriptions, backend keywords, A+ briefs, image prompts / creative concepts | ✅ | #8–#9 Listing & Content; #26 Creative Intelligence (image compliance, vision checks, creative briefs) |
| 5 – Pricing & Market Intelligence | Competitor price comparison, benchmarking, margin calculator, fees, recommended price, positioning | ✅ | #11 Pricing & Market Intelligence; #25 Market Research |
| 6 – Warehouse & Inventory | FBA/FBM tracking, ageing, reorder, stock-out alerts, forecasting, reconciliation | ✅ | #12 Inventory & Warehouse |
| 7 – Dashboard & Onboarding | Client dashboard, brand performance, sales & SKU performance, returns/RTO, inventory overview, automated onboarding | Partly | ✅ #17 Ads & Performance; ✅ #18 dashboard brand health overview; ✅ #19 client report PDF; ✅ #23–#24 Marketplace Performance; 🔄 #28 Client Onboarding; ⏳ client-facing dashboard; ⏳ dedicated returns/RTO |
| 8 – Sales Agent & Pilot | Prospect discovery, prospect audit, personalised email, CRM, follow-ups, test with 2–3 brands | Partly | ✅ #27 Sales agent; ⏳ pilot with real brands |

Open housekeeping PRs: 🔄 #14 (launch readiness migration safe to re-run), 🔄 #15 (inventory migration timestamp).

## 3. Next phases

### Phase A — Merge and stabilise (now)

| Item | Why | Status |
| --- | --- | --- |
| Review and merge PR #28 (Client Onboarding), resolving its small `schema.ts`/sidebar conflict with the merged Sales agent | Completes the ten planned agents | 🔄 |
| Merge PR #14 and #15 | Defined migration order; safe re-runs | 🔄 |
| Apply all migrations to the production Supabase project and smoke-test each agent with a real API key | Several AI steps were only tested without a live key | ⏳ |
| Commit these five reference docs to `docs/` | Single source of truth for future work | 🔄 (this PR) |

### Phase B — Pilot readiness (validate with 2–3 real brands)

| Item | Acceptance |
| --- | --- |
| Run every agent end to end on 2–3 pilot brands across different categories | Each agent produces a usable output; issues logged |
| Extraction benchmark for the audit | ≥ 90% precision on a hand-checked set of supported pages |
| Evidence check | Every audit finding traceable; zero fabricated metrics |
| **Token and cost logging** (`agent_runs` / `usage_logs`) | Input/output tokens, model and estimated ₹ cost recorded per run and per brand |
| Team invites and role changes | Owner can invite members and viewers from the app |
| Promote agents from *Beta* to *Live* in `agents.ts` | Only after real client use |

### Phase C — Client Portal (hybrid model)

| Item | Notes |
| --- | --- |
| Client organizations and logins, per-brand access policies | Extend RLS: client users see only their brands |
| Client views: overview, catalogue, listing progress, marketplace performance, sales and profitability, inventory, returns/RTO, recommendations, reports | Reuse brand overview and client report data |
| Client uploads, requests and **approvals** (`approvals` table) | Approve listings/creatives/prices before the team acts |
| Supabase Storage for original uploads and report archives (with storage RLS) | |

### Phase D — Orchestrator

| Item | Notes |
| --- | --- |
| `agent_runs` generic run log (status, model, tokens, cost, error) | Prerequisite; shared with Phase B cost logging |
| Brand context pack service | Compact per-brand summary from latest agent outputs |
| Router (Haiku) with one tool per agent action; planner (Opus) for multi-step requests | Routes only to beta/live agents |
| Approval gate for any external action | Nothing changes live without a person |

### Phase E — Automation and integrations (after paying clients)

| Item | Notes |
| --- | --- |
| n8n (self-hosted) or scheduled jobs: weekly performance reviews, stock alerts, sales follow-up reminders | Check n8n Sustainable Use License before letting clients configure workflows |
| Amazon SP-API reports import | One marketplace at a time; marketplace-specific fee and stock rules |
| Flipkart Seller Hub, Shopify, then Walmart / eBay for global | |
| Marketplace Operations agent: bulk listing files, then API publishing | Behind approval gate |
| Returns & RTO analyst with dedicated returns reports | |
| Image generation via an external service from creative briefs | |
| Message Batches API for large catalogue runs | Cost reduction |
| Email sending / CRM sync for the Sales agent | Keep human approval before each send |

### Phase F — Commercial

| Item |
| --- |
| Public self-serve **basic audit** on the marketing homepage as lead magnet |
| Subscriptions / service packages per client (`subscriptions`) |
| Per-client API cost vs. revenue reporting |
| Validate starting prices (audit ₹2,999–₹4,999; launch ₹15k–30k; SKU optimisation ₹10k–20k; monthly management ₹20k–40k) |

## 4. Working rules for future development

1. Build **one module at a time**; test before moving on (unit tests, RLS test, build, lint, typecheck).
2. Every module = migration + SQL Editor version + RLS test + domain rules + optional AI half + pages + registry entry.
3. Numbers in code, interpretation in AI. Never fabricate data; label estimates.
4. Human approval before anything leaves ElevanX or changes a marketplace.
5. Keep the API key server-side; never use the service-role key in the app.
6. Minimise spend: Haiku for bulk, Opus for analysis, batch, cache, reuse by hash.
7. Update these five documents in the same PR as any change to agents, tables or scope.

## 5. Budget checkpoint

Initial experiment budget ₹5,000–₹10,000. Current infrastructure is on free tiers (Supabase, Vercel, GitHub) plus pay-as-you-go Claude API. Known unit costs: audit ≈ US$0.20–0.40; 250-SKU Product Intelligence AI ≈ ₹20. Add per-run cost logging (Phase B) before onboarding more than 3 brands.
