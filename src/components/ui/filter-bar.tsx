import type { ReactNode } from "react";
import { Search } from "lucide-react";
import { buttonClass } from "./button";
import Link from "next/link";

/** A GET form for list filters: works without JavaScript and keeps state in the URL. */
export function FilterBar({ children, resetHref, active }: { children: ReactNode; resetHref: string; active: boolean }) {
  return (
    <form method="get" className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" role="search">
      {children}
      <div className="flex gap-2">
        <button type="submit" className={buttonClass("secondary")}>
          <Search className="size-4" aria-hidden />
          Apply
        </button>
        {active ? (
          <Link href={resetHref} className={buttonClass("ghost")}>
            Clear
          </Link>
        ) : null}
      </div>
    </form>
  );
}
