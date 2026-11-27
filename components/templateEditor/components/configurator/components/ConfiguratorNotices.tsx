"use client";
/** Compact connection, validation, and contract-loading notices for the node drawer. */
import { AlertTriangle, ChevronRight, RefreshCw, Unplug } from "lucide-react";
import { Button } from "../../../../ui/button";

export function ConfiguratorNotices({
  locked,
  problems,
  contractError,
  onRetryContract,
}: {
  locked: boolean;
  problems?: string[];
  contractError: boolean;
  onRetryContract: () => void;
}) {
  return (
    <>
      {locked && (
        <div className="mb-3 flex items-start gap-2 rounded-md border border-warning/30 bg-warning/[0.04] px-3 py-2">
          <Unplug size={13} className="mt-0.5 shrink-0 text-warning" />
          <p className="text-[12px] leading-relaxed text-warning/90 m-0">
            Connect this node on the canvas to receive upstream outputs. You can edit it now.
          </p>
        </div>
      )}
      {problems && problems.length > 0 && (
        <details className="group mb-3 rounded-md border border-destructive/30 bg-destructive/[0.04]">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-[12px] font-medium text-destructive">
            <AlertTriangle size={13} className="shrink-0" />
            <span>
              {problems.length} configuration {problems.length === 1 ? "issue" : "issues"}
            </span>
            <ChevronRight
              size={13}
              className="ml-auto shrink-0 transition-transform group-open:rotate-90"
            />
          </summary>
          <ul className="grid gap-1 border-t border-destructive/20 px-3 py-2 text-[12px] text-destructive">
            {problems.map((problem, index) => (
              <li key={`${index}:${problem}`} className="list-disc pl-4 marker:text-destructive/60">
                {problem}
              </li>
            ))}
          </ul>
        </details>
      )}
      {contractError && (
        <div className="mb-3 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/[0.04] px-3 py-2">
          <AlertTriangle size={13} className="mt-0.5 shrink-0 text-destructive" />
          <p className="flex-1 text-[12px] leading-relaxed text-destructive m-0">
            This node&apos;s contract couldn&apos;t load. Retry to edit its settings and outputs.
          </p>
          <Button variant="outline" size="xs" className="shrink-0" onClick={onRetryContract}>
            <RefreshCw size={12} /> Retry
          </Button>
        </div>
      )}
    </>
  );
}
