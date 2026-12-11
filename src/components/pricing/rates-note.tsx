import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { DEFAULT_RATES_NOTE, MARKETPLACE_LABELS, MARKETPLACES, type PricingSettings } from "@/lib/domain/pricing";

/** Says plainly when margins rest on assumed (unchecked) marketplace fee rates. */
export function RatesNote({ settings }: { settings: PricingSettings }) {
  const unchecked = MARKETPLACES.filter((m) => !settings[m].checked);
  if (!unchecked.length) return null;
  return (
    <Alert tone="info" className="mb-6">
      <strong className="font-semibold">
        {unchecked.map((m) => MARKETPLACE_LABELS[m]).join(" and ")} margins use assumed fee rates.
      </strong>{" "}
      {DEFAULT_RATES_NOTE}{" "}
      <Link href="/pricing/fees" className="font-semibold text-brand-600 hover:text-brand-700">
        Check the fee tables
      </Link>
    </Alert>
  );
}
