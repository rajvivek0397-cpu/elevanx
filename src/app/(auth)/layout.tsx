import { Logo } from "@/components/ui/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-navy-950 p-10 text-white lg:flex">
        <div aria-hidden className="absolute -right-24 -top-24 size-96 rounded-full bg-brand-500/20 blur-3xl" />
        <Logo inverted />
        <div className="relative max-w-md">
          <p className="text-sm font-medium uppercase tracking-wider text-brand-400">Admin portal</p>
          <h1 className="mt-3 text-3xl font-semibold leading-tight">
            Launch and grow D2C brands on India&apos;s marketplaces.
          </h1>
          <p className="mt-4 text-slate-300">
            Manage brand onboarding, product catalogues and audits for every client in one secure workspace.
          </p>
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
