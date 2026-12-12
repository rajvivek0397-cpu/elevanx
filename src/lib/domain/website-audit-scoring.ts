// Website Health Score, worked out in code from the rule checks only.
// Claude never sets a score.
//
// Category score = 100 × Σ(check weight × result) ÷ Σ(check weight), over the
// category's checks that could run. Result: pass 1, warning 0.5, fail 0.
// Check weight by severity: critical 5, high 3, medium 2, low 1.
// Checks marked "unavailable" are left out, so they never count as a fail.
// A category with no checks that could run has no score.
// Overall = Σ(category score × category weight) ÷ Σ(weights of scored categories).

import type { Severity } from "@/lib/validation/audit-report";
import { WEBSITE_CATEGORY_KEYS, WEBSITE_CATEGORY_WEIGHTS, type CategoryScore, type CheckResult } from "@/lib/validation/website-audit";

export const SEVERITY_WEIGHT: Record<Severity, number> = { critical: 5, high: 3, medium: 2, low: 1 };
const RESULT_VALUE = { pass: 1, warning: 0.5, fail: 0 } as const;

export const SCORING_METHOD =
  "Each category is scored 0-100 from its rule checks that could run (pass = full marks, warning = half, fail = none; critical checks count 5×, high 3×, medium 2×, low 1×). Checks that could not run are left out, not counted as fails. The overall score weights the categories: SEO 20%, product listing 25%, user experience 20%, conversion 15%, trust 10%, technical 10%; categories with no score are left out and the rest re-weighted. Weights are ElevanX product choices, not industry benchmarks.";

export function scoreCategories(checks: CheckResult[]): CategoryScore[] {
  return WEBSITE_CATEGORY_KEYS.map((category) => {
    const own = checks.filter((c) => c.category === category);
    const ran = own.filter((c) => c.status !== "unavailable");
    let earned = 0;
    let possible = 0;
    for (const c of ran) {
      const w = SEVERITY_WEIGHT[c.severity];
      possible += w;
      earned += w * RESULT_VALUE[c.status as keyof typeof RESULT_VALUE];
    }
    return {
      category,
      weight: WEBSITE_CATEGORY_WEIGHTS[category],
      score: possible ? Math.round((100 * earned) / possible) : null,
      passed: own.filter((c) => c.status === "pass").length,
      warnings: own.filter((c) => c.status === "warning").length,
      failed: own.filter((c) => c.status === "fail").length,
      unavailable: own.filter((c) => c.status === "unavailable").length,
    };
  });
}

export function overallWebsiteScore(categories: CategoryScore[]): number | null {
  const scored = categories.filter((c) => c.score !== null && c.weight > 0);
  const totalWeight = scored.reduce((s, c) => s + c.weight, 0);
  if (!totalWeight) return null;
  return Math.round(scored.reduce((s, c) => s + (c.score as number) * c.weight, 0) / totalWeight);
}
