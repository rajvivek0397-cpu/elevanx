import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Building2, Check, ClipboardCheck, Package, ScanSearch, Sparkles } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { buttonClass } from "@/components/ui/button";
import { AgentStatusBadge } from "@/components/status-badges";
import { AGENT_ICONS, DEFAULT_AGENT_ICON } from "@/components/agents/agent-icons";
import { AGENTS } from "@/lib/domain/agents";

export const metadata: Metadata = {
  title: { absolute: "ElevanX · AI e-commerce accelerator for Indian brands" },
  description:
    "ElevanX helps Indian D2C and retail brands get marketplace-ready: brand onboarding, product catalogues, brand health audits and AI agents.",
  robots: { index: true, follow: true },
};

const SERVICES = [
  {
    icon: Building2,
    title: "Brand onboarding",
    text: "A clear onboarding track for every brand, from first conversation to go-live.",
    points: ["Brand profile and contacts", "Onboarding status at a glance", "Task list per brand"],
  },
  {
    icon: Package,
    title: "Catalogue management",
    text: "Clean, consistent product data that marketplaces accept the first time.",
    points: ["SKUs with MRP and selling price", "Bulk CSV upload with checks", "Duplicate and error flags"],
  },
  {
    icon: ScanSearch,
    title: "Brand health audits",
    text: "A structured look at your website and marketplace readiness before you scale.",
    points: ["Website and storefront review", "Readiness checklist", "Prioritised fix list"],
  },
  {
    icon: Sparkles,
    title: "AI agents",
    text: "Agents for listings, pricing, creatives and inventory are on our roadmap.",
    points: ["Built on your brand's own data", "Reviewed by the ElevanX team", "Released one by one"],
  },
];

const STEPS = [
  { title: "Onboard", text: "We set up your brand profile, contacts and an onboarding plan." },
  { title: "Organise", text: "Your catalogue is cleaned up and loaded with correct pricing." },
  { title: "Audit", text: "We review your storefront and marketplace readiness." },
  { title: "Grow", text: "Fixes are prioritised and tracked until your brand is live." },
];

const NAV = [
  { href: "#services", label: "What we do" },
  { href: "#how", label: "How it works" },
  { href: "#agents", label: "AI agents" },
];

function contactHref() {
  const email = process.env.ELEVANX_CONTACT_EMAIL?.trim();
  return email ? `mailto:${email}?subject=${encodeURIComponent("Brand enquiry for ElevanX")}` : null;
}

export default function Home() {
  const contact = contactHref();
  const cta = contact ? { href: contact, label: "Talk to our team" } : { href: "/login", label: "Client sign in" };
  const liveOrBuilding = AGENTS.filter((a) => a.status !== "planned").length;

  return (
    <div className="bg-white">
      {/* Hero */}
      <header className="surface-hero relative overflow-hidden text-white">
        <div aria-hidden className="grid-texture pointer-events-none absolute inset-0" />
        <div aria-hidden className="pointer-events-none absolute -right-32 -top-40 size-[36rem] rounded-full bg-brand-500/25 blur-3xl" />

        <nav className="relative mx-auto flex max-w-7xl items-center justify-between px-6 py-6 lg:px-10" aria-label="Main">
          <Link href="/" aria-label="ElevanX home">
            <Logo inverted />
          </Link>
          <div className="hidden items-center gap-8 text-sm font-semibold text-slate-300 md:flex">
            {NAV.map((item) => (
              <a key={item.href} href={item.href} className="transition-colors hover:text-white">
                {item.label}
              </a>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Link href="/login" className="hidden rounded-full px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-white/10 sm:inline-flex">
              Sign in
            </Link>
            <a href={contact ?? "#contact"} className={buttonClass("primary", "md")}>
              Get started
            </a>
          </div>
        </nav>

        <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-6 pb-24 pt-12 lg:grid-cols-[1.15fr_1fr] lg:px-10 lg:pb-32 lg:pt-20">
          <div>
            <p className="eyebrow inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-brand-300">
              <span className="size-1.5 rounded-full bg-brand-400" aria-hidden />
              AI e-commerce accelerator for India
            </p>
            <h1 className="mt-6 font-display text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl xl:text-6xl">
              Launch, list and <span className="text-gradient-brand">grow</span> your brand on India&apos;s marketplaces.
            </h1>
            <p className="mt-6 max-w-xl text-lg text-slate-300">
              ElevanX gets D2C and retail brands marketplace-ready: structured onboarding, clean product catalogues and brand health audits, with AI agents on the way to
              take on the repetitive work.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <a href={cta.href} className={buttonClass("primary", "lg")}>
                {cta.label}
                <ArrowRight className="size-4" aria-hidden />
              </a>
              <a href="#services" className="inline-flex h-12 items-center gap-2 rounded-full border border-white/20 px-6 font-semibold text-white transition-colors hover:bg-white/10">
                See what we do
              </a>
            </div>
          </div>

          {/* Product glimpse: the real agent roadmap, not invented metrics. */}
          <div className="relative">
            <div aria-hidden className="absolute -inset-6 rounded-[2rem] bg-gradient-to-br from-brand-500/30 to-navy-500/20 blur-2xl" />
            <div className="relative rounded-3xl border border-white/10 bg-white/[0.06] p-6 shadow-2xl backdrop-blur-xl">
              <div className="flex items-center justify-between">
                <div>
                  <p className="eyebrow text-slate-400">Agent roadmap</p>
                  <p className="mt-1 font-display text-lg font-bold">ElevanX AI agents</p>
                </div>
                <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-slate-200">{AGENTS.length} agents</span>
              </div>
              <ul className="mt-5 space-y-2.5">
                {AGENTS.slice(0, 5).map((agent) => {
                  const Icon = AGENT_ICONS[agent.slug] ?? DEFAULT_AGENT_ICON;
                  return (
                    <li key={agent.slug} className="flex items-center gap-3 rounded-2xl bg-white p-3 text-navy-900">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-brand-400">
                        <Icon className="size-5" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold">{agent.name}</p>
                        <p className="truncate text-xs text-muted">{agent.summary}</p>
                      </div>
                      <AgentStatusBadge status={agent.status} />
                    </li>
                  );
                })}
              </ul>
              <p className="mt-4 text-xs text-slate-400">
                {liveOrBuilding} in development, the rest planned. <a href="#agents" className="font-semibold text-brand-300 hover:text-brand-200">See all agents</a>
              </p>
            </div>
          </div>
        </div>
      </header>

      {/* Pillars strip */}
      <section aria-label="What ElevanX covers" className="border-b border-line bg-white">
        <ul className="mx-auto grid max-w-7xl grid-cols-2 gap-px bg-line md:grid-cols-4">
          {SERVICES.map(({ icon: Icon, title }) => (
            <li key={title} className="flex items-center gap-3 bg-white px-6 py-6 lg:px-10">
              <Icon className="size-5 text-brand-500" aria-hidden />
              <span className="font-display text-sm font-bold text-navy-900">{title}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Services */}
      <section id="services" className="scroll-mt-8 bg-canvas py-24">
        <div className="mx-auto max-w-7xl px-6 lg:px-10">
          <div className="max-w-2xl">
            <p className="eyebrow text-brand-600">What we do</p>
            <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">One partner from first listing to steady growth.</h2>
            <p className="mt-4 text-lg text-muted">Everything a brand needs to get onto India&apos;s marketplaces, run by one team in one workspace.</p>
          </div>
          <div className="mt-14 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
            {SERVICES.map(({ icon: Icon, title, text, points }) => (
              <article key={title} className="group flex flex-col overflow-hidden rounded-3xl border border-line/80 bg-white shadow-card transition-all duration-200 hover:-translate-y-1 hover:shadow-lift">
                <div className="surface-hero relative h-32 overflow-hidden">
                  <div aria-hidden className="grid-texture absolute inset-0" />
                  <div aria-hidden className="absolute -bottom-10 -right-6 size-36 rounded-full bg-brand-500/40 blur-2xl transition-transform duration-500 group-hover:scale-125" />
                  <span className="absolute bottom-5 left-6 flex size-12 items-center justify-center rounded-2xl bg-white text-brand-600 shadow-lg">
                    <Icon className="size-6" aria-hidden />
                  </span>
                </div>
                <div className="flex flex-1 flex-col p-6">
                  <h3 className="font-display text-lg font-bold text-navy-900">{title}</h3>
                  <p className="mt-2 text-sm text-muted">{text}</p>
                  <ul className="mt-5 space-y-2 text-sm text-navy-800">
                    {points.map((point) => (
                      <li key={point} className="flex gap-2">
                        <Check className="mt-0.5 size-4 shrink-0 text-brand-500" aria-hidden />
                        {point}
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-8 bg-white py-24">
        <div className="mx-auto grid max-w-7xl gap-14 px-6 lg:grid-cols-[0.9fr_1.1fr] lg:px-10">
          <div>
            <p className="eyebrow text-brand-600">How it works</p>
            <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">A simple path to marketplace-ready.</h2>
            <p className="mt-4 text-lg text-muted">Four steps, tracked in the ElevanX workspace so you always know where your brand stands.</p>
            <div className="mt-8 flex items-center gap-3 rounded-2xl border border-line bg-canvas p-4">
              <ClipboardCheck className="size-5 shrink-0 text-brand-500" aria-hidden />
              <p className="text-sm text-navy-800">Every brand gets its own profile, catalogue, tasks and audit history.</p>
            </div>
          </div>
          <ol className="grid gap-4 sm:grid-cols-2">
            {STEPS.map((step, i) => (
              <li key={step.title} className="relative overflow-hidden rounded-3xl border border-line/80 bg-white p-7 shadow-card">
                <span aria-hidden className="absolute -right-2 -top-6 font-display text-8xl font-extrabold text-navy-900/[0.04]">
                  {i + 1}
                </span>
                <span className="flex size-10 items-center justify-center rounded-full bg-gradient-to-br from-brand-400 to-brand-600 font-display text-sm font-extrabold text-white shadow-glow">
                  0{i + 1}
                </span>
                <h3 className="mt-5 font-display text-xl font-bold text-navy-900">{step.title}</h3>
                <p className="mt-2 text-sm text-muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Agents */}
      <section id="agents" className="surface-hero relative scroll-mt-8 overflow-hidden py-24 text-white">
        <div aria-hidden className="grid-texture pointer-events-none absolute inset-0" />
        <div className="relative mx-auto max-w-7xl px-6 lg:px-10">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-2xl">
              <p className="eyebrow text-brand-300">AI agents</p>
              <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">The agents we are building for your brand.</h2>
              <p className="mt-4 text-lg text-slate-300">
                This is our roadmap. Each agent is released only when it works end to end, and its status here is kept honest.
              </p>
            </div>
          </div>
          <ul className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {AGENTS.map((agent) => {
              const Icon = AGENT_ICONS[agent.slug] ?? DEFAULT_AGENT_ICON;
              return (
                <li key={agent.slug} className="flex flex-col rounded-3xl border border-white/10 bg-white/[0.05] p-6 backdrop-blur transition-colors hover:bg-white/[0.09]">
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex size-11 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-600 text-white">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <AgentStatusBadge status={agent.status} />
                  </div>
                  <h3 className="mt-5 font-display text-base font-bold">{agent.name}</h3>
                  <p className="mt-2 text-sm text-slate-300">{agent.summary}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* CTA */}
      <section id="contact" className="scroll-mt-8 bg-white py-24">
        <div className="mx-auto max-w-7xl px-6 lg:px-10">
          <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-brand-500 via-brand-500 to-brand-700 px-8 py-14 text-white shadow-glow sm:px-14">
            <div aria-hidden className="absolute -right-20 -top-20 size-80 rounded-full bg-white/15 blur-2xl" />
            <div aria-hidden className="absolute -bottom-24 left-1/3 size-72 rounded-full bg-navy-900/25 blur-3xl" />
            <div className="relative flex flex-wrap items-center justify-between gap-8">
              <div className="max-w-xl">
                <h2 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Ready to get your brand marketplace-ready?</h2>
                <p className="mt-3 text-lg text-white/85">Tell us about your brand and we&apos;ll plan your onboarding together.</p>
              </div>
              <a href={cta.href} className="inline-flex h-12 items-center gap-2 rounded-full bg-navy-950 px-7 font-semibold text-white shadow-lg transition-colors hover:bg-navy-800">
                {cta.label}
                <ArrowUpRight className="size-4" aria-hidden />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-line bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-6 px-6 py-10 lg:px-10">
          <div>
            <Logo />
            <p className="mt-2 text-sm text-muted">AI e-commerce accelerator for Indian D2C and retail brands.</p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-sm font-semibold text-navy-800">
            {NAV.map((item) => (
              <a key={item.href} href={item.href} className="hover:text-brand-600">
                {item.label}
              </a>
            ))}
            <Link href="/login" className="hover:text-brand-600">
              Sign in
            </Link>
          </div>
        </div>
        <p className="border-t border-line py-5 text-center text-xs text-muted">© {new Date().getFullYear()} ElevanX</p>
      </footer>
    </div>
  );
}
