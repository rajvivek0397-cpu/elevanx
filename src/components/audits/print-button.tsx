"use client";

import { Download } from "lucide-react";
import { buttonClass } from "@/components/ui/button";

/** Opens the browser's print dialog, where the report can be saved as a PDF. */
export function PrintReportButton() {
  return (
    <button type="button" onClick={() => window.print()} className={buttonClass("secondary", "md", "print:hidden")}>
      <Download className="size-4" aria-hidden /> Download PDF
    </button>
  );
}
