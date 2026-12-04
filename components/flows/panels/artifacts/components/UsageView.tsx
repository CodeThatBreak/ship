"use client";
import { Activity } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtDuration, fmtTokensCompact } from "@/lib/format";
import { PlainArtifact } from "./PlainArtifact";
import { formatCostCents } from "../../utils/costFormat";
import type { ArtifactPayload } from "../types/artifactPayload";
import { parseUsagePayload } from "../utils/usagePayload";
import { buildUsageSplit, formatShare, type UsageSplitRow } from "../utils/usageSplit";

/** Legend copy per token category (display order matches the split bar). */
const SPLIT_LABELS: Record<UsageSplitRow["key"], string> = {
  cache: "Cache (read + write)",
  input: "Input (uncached)",
  output: "Output",
};

/** Chart-token palette — blue cache, amber input, green output. */
const SPLIT_COLORS: Record<UsageSplitRow["key"], string> = {
  cache: "bg-chart-1",
  input: "bg-chart-3",
  output: "bg-chart-2",
};

/**
 * The `usage` artifact renderer (Task 21, use case 8d): one run's token/cost
 * facts as a stat card — model pill, total tokens and estimated cost figures,
 * a cache/input/output split bar with a per-category legend, and the estimate
 * note with the run duration in the footer. Presentational only (AGENTS §2.2):
 * the loaded artifact in, JSX out — loading and error states live in the
 * shared `ArtifactLoader` wrapper, the empty state here.
 */
export const UsageView = ({ artifact }: { artifact: ArtifactPayload }) => {
  const usage = parseUsagePayload(artifact.content);
  if (!usage) {
    return <PlainArtifact content={artifact.content} />;
  }
  const { total, rows } = buildUsageSplit(usage);
  const showFooter = usage.estimated || usage.durationMs != null;

  return (
    <section className="rounded-xl border border-border bg-background p-6">
      <header className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[13px] font-medium uppercase tracking-[0.8px] text-muted-foreground">
          <Activity size={14} aria-hidden /> Run usage
        </h2>
        {usage.model && (
          <span className="rounded-full border border-border px-3.5 py-1 font-mono text-[13px] text-foreground">
            {usage.model}
          </span>
        )}
      </header>

      <div className="mt-5 flex items-end justify-between gap-6">
        <div>
          <p className="text-[15px] leading-5 text-muted-foreground">Total tokens</p>
          <p className="mt-1.5 font-mono text-[44px] font-medium leading-none tracking-tight text-foreground tabular-nums">
            {fmtTokensCompact(total)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[15px] leading-5 text-muted-foreground">
            {usage.estimated ? "Estimated cost" : "Cost"}
          </p>
          <p className="mt-1.5 font-mono text-[32px] font-medium leading-none text-foreground tabular-nums">
            {usage.costCents != null ? formatCostCents(usage.costCents) : "—"}
          </p>
        </div>
      </div>

      {total > 0 && (
        <>
          <div
            className="mt-6 flex h-2 gap-[3px]"
            role="img"
            aria-label="Token split: cache, uncached input, output"
          >
            {rows.map((row) => (
              <div
                key={row.key}
                className={cn("h-2 basis-0 rounded-full", SPLIT_COLORS[row.key])}
                style={{ flexGrow: row.tokens }}
              />
            ))}
          </div>
          <ul className="mt-4 space-y-2.5">
            {rows.map((row) => (
              <li key={row.key} className="flex items-center gap-3 text-[15px] leading-6">
                <span className={cn("h-2.5 w-2.5 shrink-0 rounded-[4px]", SPLIT_COLORS[row.key])} aria-hidden />
                <span className="flex-1 text-foreground">{SPLIT_LABELS[row.key]}</span>
                <span className="font-medium text-foreground tabular-nums">{fmtTokensCompact(row.tokens)}</span>
                <span className="w-10 text-right text-[13px] text-muted-foreground tabular-nums">
                  {formatShare(row.pct)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {showFooter && (
        <footer className="mt-5 flex items-center justify-between gap-4 border-t border-border pt-4 text-[13px] text-muted-foreground">
          {usage.estimated && <p className="m-0">Cost is estimated from list prices. Billed value unavailable.</p>}
          {usage.durationMs != null && <span className="ml-auto tabular-nums">{fmtDuration(usage.durationMs)}</span>}
        </footer>
      )}
    </section>
  );
};
