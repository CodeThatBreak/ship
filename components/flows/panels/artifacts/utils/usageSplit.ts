import { uncachedInputTokens } from "@/lib/usage";
import type { UsagePayloadView } from "./usagePayload";

/** One token category of a run's usage, in the order the split bar and
 *  legend render it (cache → uncached input → output). */
export interface UsageSplitRow {
  key: "cache" | "input" | "output";
  tokens: number;
  /** Share of the run's total in whole percents (0–100). */
  pct: number;
}

/** The cache / uncached-input / output split behind the usage view's bar:
 *  cache is read + write, input is the uncached portion, output as-is.
 *  Zero-token categories drop out (no zero-width bar segment, no legend row). */
export const buildUsageSplit = (
  usage: Pick<UsagePayloadView, "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens">,
): { total: number; rows: UsageSplitRow[] } => {
  const cache = usage.cacheReadTokens + usage.cacheWriteTokens;
  const input = uncachedInputTokens(usage);
  const output = usage.outputTokens;
  const total = cache + input + output;
  const pctOf = (tokens: number) => (total > 0 ? (tokens / total) * 100 : 0);
  const rows = [
    { key: "cache" as const, tokens: cache, pct: pctOf(cache) },
    { key: "input" as const, tokens: input, pct: pctOf(input) },
    { key: "output" as const, tokens: output, pct: pctOf(output) },
  ].filter((row) => row.tokens > 0);
  return { total, rows };
};

/** Whole-percent share label — "~90%" once it rounds to a visible percent,
 *  "<1%" below the display threshold (10k of 1.4M), mirroring the estimate
 *  quality of the underlying rounding rather than implying precision. */
export const formatShare = (pct: number): string => (pct >= 1 ? `~${Math.round(pct)}%` : "<1%");
