export type MonthlyCount = { month: string; label: string; brands: number };

/** Last `months` calendar months (oldest first), counting brands created in each. */
export function bucketByMonth(createdAt: string[], months: number, now: Date = new Date()): MonthlyCount[] {
  const buckets: MonthlyCount[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    buckets.push({ month, label: d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }), brands: 0 });
  }
  const index = new Map(buckets.map((b, i) => [b.month, i]));
  for (const iso of createdAt) {
    const i = index.get(iso.slice(0, 7));
    if (i !== undefined) buckets[i].brands += 1;
  }
  return buckets;
}
