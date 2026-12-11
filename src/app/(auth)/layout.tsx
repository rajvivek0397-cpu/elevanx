import Link from "next/link";
import { Check } from "lucide-react";
import { Logo } from "@/components/ui/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="surface-hero relative hidden flex-col justify-between overflow-hidden p-12 text-white lg:flex">
        <div aria-hidden className="grid-texture pointer-events-none absolute inset-0" />
        <div aria-hidden className="absolute -right-24 -top-24 size-96 rounded-full bg-brand-500/25 blur-3xl" />
        <Link href="/" className="relative" aria-label="ElevanX home">
          <Logo inverted />
        </Link>
        <div className="relative max-w-md">
          <p className="eyebrow text-brand-300">Admin portal</p>
          <h1 className="mt-4 font-display text-4xl font-extrabold leading-tight tracking-tight">
            Launch and grow D2C brands on India&apos;s marketplaces.
          </h1>
          <p className="mt-4 text-lg text-slate-300">
            Manage brand onboarding, product catalogues and audits for every client in one secure workspace.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-slate-200">
            {["Brand onboarding with tasks", "Product catalogues with CSV checks", "Brand health audit requests"].map((item) => (
              <li key={item} className="flex items-center gap-3">
                <span className="flex size-6 items-center justify-center rounded-full bg-brand-500/20 text-brand-300">
                  <Check className="size-3.5" aria-hidden />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-slate-400">© {new Date().getFullYear()} ElevanX</p>
      </div>
      <div className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
