// Product roadmap for ElevanX AI agents. Brand Health Audit, Product
// Intelligence, Content & Listing, Creative Intelligence, Pricing & Market
// Intelligence, Inventory & Warehouse, Ads & Performance, Marketplace
// Performance, Returns & RTO, Market Research and Client Onboarding run in beta; the rest are not operational yet.
// Change an agent's status only when it really runs end to end.

export type AgentStatus = "planned" | "in_development" | "beta" | "live";

export type AgentDefinition = {
  slug: string;
  name: string;
  summary: string;
  plannedCapabilities: string[];
  status: AgentStatus;
  /** Data the agent will need from ElevanX before it can run. */
  needs: string[];
  /** Where the agent runs in the app, once it can be run. */
  href?: string;
  /** Whether a step of the agent calls Claude (needs ANTHROPIC_API_KEY). */
  usesClaude?: boolean;
};

export const AGENT_STATUS_LABELS: Record<AgentStatus, string> = {
  planned: "Planned",
  in_development: "In development",
  beta: "Beta",
  live: "Live",
};

export const AGENTS: AgentDefinition[] = [
  {
    slug: "brand-health-audit",
    href: "/audits",
    usesClaude: true,
    name: "Brand Health Audit",
    summary: "Website audit agent: crawls a brand's site within robots.txt, runs 26 rule checks with evidence, has Claude explain them, and scores six weighted categories. Staff approve each report before the client sees it.",
    plannedCapabilities: [
      "SEO, product listing, user experience, conversion, trust and technical scores, calculated in code",
      "Every finding shows its evidence; checks that couldn't run are marked, not failed",
      "Admin review: edit or hide findings, then approve for the client portal",
      "Price checks against the catalogue (advanced audit)",
      "Downloadable report with the top fixes",
      "Launch readiness audit and launch plan for brands not online yet",
    ],
    status: "beta",
    needs: ["Brand profile", "Website URL", "Product catalogue (advanced audit)"],
  },
  {
    slug: "sales",
    href: "/sales",
    usesClaude: true,
    name: "ElevanX Sales",
    summary: "Finds brands that don't sell online yet, checks their website and online presence, writes a personalised audit and drafts a cold email with follow-ups, in a simple built-in sales pipeline.",
    plannedCapabilities: [
      "Prospects typed in, imported from Excel or CSV, or suggested by Claude's web research (marked as an estimate, with sources)",
      "Online presence check: own shop, marketplace and social links found on the website",
      "Personalised audit with the Brand Health Audit engine",
      "Cold email and follow-ups drafted by Claude, to copy or open in your own email app (nothing is sent automatically)",
      "Pipeline stages, follow-up dates, history of calls, notes and emails, and won prospects added as brands",
    ],
    status: "beta",
    needs: ["Prospect list (typed in, a file, or Claude's web research)", "Claude API key for the audit, web research and emails"],
  },
  {
    slug: "product-intelligence",
    href: "/intelligence",
    usesClaude: true,
    name: "Product Intelligence",
    summary: "Analyses a brand's SKU sheet: flags missing details and listing problems, maps marketplace categories and finds opportunities.",
    plannedCapabilities: [
      "Excel or CSV SKU sheet upload",
      "Missing-attribute and listing checks per SKU",
      "AI marketplace categories and catalogue opportunities",
    ],
    status: "beta",
    needs: ["SKU sheet (Excel or CSV)", "Claude API key for the AI step"],
  },
  {
    slug: "content-listing",
    href: "/listings",
    usesClaude: true,
    name: "Content & Listing",
    summary: "Writes Amazon and Flipkart titles, bullet points, descriptions, backend keywords and A+ briefs from a brand's analysed SKU sheet, for the team to review and approve.",
    plannedCapabilities: [
      "Amazon and Flipkart titles, 5 bullets, description and backend keywords per SKU",
      "A+ content brief for the designer",
      "Style checks and a guard that flags numbers or claims not in the product data",
      "Review, edit and approve each SKU, then export approved content as CSV",
    ],
    status: "beta",
    needs: ["Product intelligence analysis of the SKU sheet", "Claude API key"],
  },
  {
    slug: "creative-intelligence",
    href: "/creatives",
    usesClaude: true,
    name: "Creative Intelligence",
    summary: "Reviews product images and creatives against Amazon.in and Flipkart image requirements, finds the angles each product is missing and writes a creative brief for the photographer or designer.",
    plannedCapabilities: [
      "Image compliance checks per marketplace: format, size, zoom, file size, pure white background and how much of the frame the product fills (measured from the pixels)",
      "Claude vision checks: added text, watermarks, badges, borders, collages, props, mock-ups and photo quality",
      "Missing-angle detection per product type (home and kitchen, clothing, footwear, accessories, beauty, electronics)",
      "Creative brief per SKU: fixes for current images, a shot list with setup and on-image text, and the final image order",
      "Upload images, or download them from the image links in the SKU sheet",
    ],
    status: "beta",
    needs: ["Product images (upload or SKU sheet links)", "Claude API key for the vision checks and the brief"],
  },
  {
    slug: "market-research",
    href: "/research",
    usesClaude: true,
    name: "Market Research",
    summary: "Summarises category demand and competing listings for a brand's target marketplaces (Amazon.in, Flipkart, Myntra, Nykaa, Meesho, quick commerce and more), with a competitor shortlist and opportunity notes.",
    plannedCapabilities: [
      "Research brief per brand: product focus, target marketplaces, price range, known competitors",
      "Category landscape summary: price bands, discounts, ratings, reviews and how concentrated each marketplace is",
      "Competitor shortlist from uploaded listing exports (Helium 10, Jungle Scout or a filled-in template) and the Pricing agent's competitor prices",
      "Search demand from Brand Analytics, Helium 10 or ad search term reports",
      "Opportunity notes, each marked as from your data, a cited web source, or an AI estimate",
      "Optional live web research by Claude, with every source linked",
    ],
    status: "beta",
    needs: ["Brand category", "Target marketplaces", "Competitor or search term files (optional)", "Claude API key"],
  },
  {
    slug: "pricing-intelligence",
    href: "/pricing",
    usesClaude: true,
    name: "Pricing & Market Intelligence",
    summary: "Works out profit and margin per SKU after Amazon and Flipkart fees and GST, recommends a selling price, compares it with competitor prices and writes a positioning report.",
    plannedCapabilities: [
      "Editable Amazon and Flipkart fee tables (commission, closing/fixed, collection, shipping, GST), marked as assumed until checked",
      "Margin and profit calculator per SKU and marketplace",
      "Recommended selling price against a target margin and the competitor median",
      "Competitor prices typed in or uploaded from CSV (no scraping)",
      "AI competitive positioning report",
    ],
    status: "beta",
    needs: ["Product intelligence analysis of the SKU sheet", "Unit costs per SKU", "Competitor prices", "Claude API key for the report"],
  },
  {
    slug: "inventory-management",
    href: "/inventory",
    usesClaude: true,
    name: "Inventory & Warehouse",
    summary: "Reads Amazon FBA, Flipkart and own-warehouse stock reports with sales history to show days of cover, stock-out alerts, reorder and FBA plans, ageing stock and count mismatches.",
    plannedCapabilities: [
      "FBA, Flipkart and own-warehouse stock by SKU and location, from Excel or CSV reports (no live marketplace connection yet)",
      "Stock ageing, days of cover and stock-out dates",
      "Simple demand forecast from uploaded sales history",
      "Reorder quantities and what to send to Amazon FBA or Flipkart",
      "Warehouse reconciliation: system vs physical counts, SKUs missing from reports",
      "AI inventory summary and action list",
    ],
    status: "beta",
    needs: ["Stock reports (Excel or CSV)", "Sales history (Excel or CSV)", "Claude API key for the report"],
  },
  {
    slug: "ads-performance",
    href: "/ads",
    usesClaude: true,
    name: "Ads & Performance",
    summary: "Reads Amazon Sponsored Products and Flipkart Ads reports to show ACoS, ROAS and TACoS per campaign and SKU, finds wasted spend and search terms to negate or scale, and writes ad recommendations.",
    plannedCapabilities: [
      "Amazon and Flipkart campaign, advertised product and search term reports from Excel or CSV (no live ad account connection yet)",
      "Spend, ad sales, ACoS, ROAS, CTR, CPC and conversion per marketplace, campaign and SKU",
      "TACoS from a total sales file (Amazon Business Report or Flipkart sales report)",
      "Wasted spend, search terms to add as negatives, bids to lower, and winners to scale or add as exact keywords",
      "AI recommendations and budget plan",
    ],
    status: "beta",
    needs: ["Ad reports (Excel or CSV)", "Total sales per SKU for TACoS", "Claude API key for the recommendations"],
  },
  {
    slug: "marketplace-performance",
    href: "/performance",
    usesClaude: true,
    name: "Marketplace Performance",
    summary: "Tracks how each brand sells on Amazon and Flipkart over time: sales this month against last month, weekly sales, sessions, conversion, buy box, cancellations, returns, ratings and account health, with a Claude performance review.",
    plannedCapabilities: [
      "Uses the same Amazon and Flipkart sales reports as the Brand Health Audit (no second upload), kept month after month as history",
      "Sales and units per 30 days against the period before, per marketplace and SKU, with a weekly sales chart",
      "Sessions, conversion and buy box trends from the Amazon Business Report",
      "Cancellation and return rates from order reports",
      "Ratings and account health checks (order defect, cancellation, late dispatch, Account Health Rating) against the marketplace limits",
      "AI performance report with this week's actions",
    ],
    status: "beta",
    needs: ["Amazon or Flipkart sales / orders reports (Excel, CSV or .txt)", "Account health figures typed in from Seller Central / Seller Hub", "Claude API key for the report"],
  },
  {
    slug: "returns-rto",
    href: "/returns",
    usesClaude: true,
    name: "Returns & RTO Intelligence",
    summary: "Shows why products come back: customer returns and RTO (never delivered) kept apart, by SKU, marketplace, COD vs prepaid, pincode and courier, with the money lost and Claude's fixes.",
    plannedCapabilities: [
      "Orders, order lines and returns stored per brand, from the same Amazon and Flipkart orders reports the other agents use (no second upload)",
      "Amazon returns report and Flipkart returns report (where RTO is a \"courier return\") read with reasons, status, courier and pincode",
      "Customer return rate and RTO rate by SKU, marketplace, payment method, pincode and courier",
      "Money lost: shipping both ways plus damaged or defective stock, and sales value returned",
      "AI recommendations: listing, packaging and quality fixes for customer returns; COD checks, pincodes and couriers for RTO",
      "Shown to clients in their portal under Returns & RTO",
    ],
    status: "beta",
    needs: ["Amazon or Flipkart orders reports with order IDs", "Amazon and Flipkart returns reports", "Claude API key for the recommendations"],
  },
  {
    slug: "client-onboarding",
    href: "/client-onboarding",
    usesClaude: true,
    name: "Client Onboarding",
    summary: "Collects everything ElevanX needs from a new brand in one checklist (company details, SKU master, photos and descriptions, marketplace accounts, pricing, margins and stock), asks the client for what is missing and sets up the brand workspace.",
    plannedCapabilities: [
      "Company and brand details: legal name, GSTIN, trademark, brand story, target customer, extra contacts",
      "Checklist that ticks itself from the SKU sheet, product photos, marketplace reports, unit costs and stock reports already uploaded for the other agents",
      "Marketplace account details: seller IDs, status, who manages each account and whether ElevanX has user access (never passwords)",
      "Claude writes the email and WhatsApp message asking the client for exactly what is still missing",
      "Brand workspace set-up: onboarding tasks for every gap, target marketplaces saved for the other agents, status moved to In progress",
    ],
    status: "beta",
    needs: ["Brand profile with a main contact", "Claude API key for the client message (optional)"],
  },
];
