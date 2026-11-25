"use client";

import Link from "next/link";
import { FolderGit2, GitMerge, Loader2, Bot, CircleAlert } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useAgentStatus } from "../hooks/useAgentStatus";
import { RunningAgentNode } from "./RunningAgentNode";
import { cn } from "@/lib/utils";

const STATUS_BAR_CLASS_NAME =
  "flex h-7 shrink-0 items-center gap-3 border-t border-border bg-background/85 px-3 text-[11px] text-muted-foreground backdrop-blur select-none";

/**
 * IDE-style status bar pinned to the bottom of the workspace shell.
 *
 * Left: running agent nodes, without a separate running-flow list.
 * Right: open MRs, repo count. Polls /api/status every 5s.
 */
export function StatusBar() {
  const { data: status, isLoading, isError, refetch } = useAgentStatus();

  if (isLoading) {
    return (
      <footer className={STATUS_BAR_CLASS_NAME}>
        <StatusBarSkeleton />
      </footer>
    );
  }

  if (isError || !status) {
    return (
      <footer className={STATUS_BAR_CLASS_NAME}>
        <StatusBarError onRetry={() => void refetch()} />
      </footer>
    );
  }

  const agents = status.agents;
  const running = status.agentsRunning;
  const mrs = status.openMrCount;
  const busy = running > 0;

  return (
    <footer className={STATUS_BAR_CLASS_NAME}>
      {/* ── left: running agent nodes ─────────────────────────────────────── */}
      <span className="inline-flex min-w-0 items-center gap-1.5">
        {busy ? (
          <Loader2 size={12} className="animate-spin text-success" />
        ) : (
          <Bot size={12} className="opacity-60" />
        )}
        <span className={cn(busy && "font-medium text-success")}>
          {running === 0
            ? "No agents running"
            : `${running} agent${running !== 1 ? "s" : ""} running`}
        </span>
        {agents.slice(0, 2).map((agent) => (
          <RunningAgentNode key={agent.nodeId} agent={agent} />
        ))}
        {agents.length > 2 && (
          <span className="hidden sm:inline">+{agents.length - 2} more</span>
        )}
      </span>

      <span className="flex-1" />

      {/* ── right: MRs + repos ─────────────────────────────────────────────── */}
      {mrs > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <GitMerge size={11} className="text-violet-400" />
          <span>
            {mrs} MR{mrs !== 1 ? "s" : ""} open
          </span>
          {status.openMrs.slice(0, 2).map((mr) => (
            <Link
              key={mr.flowId}
              href={`/flows/${mr.flowId}`}
              className="font-mono text-[10px] transition-colors hover:text-foreground"
            >
              {mr.taskKey}
            </Link>
          ))}
        </span>
      )}
      <span
        className="hidden items-center gap-1.5 md:inline-flex"
        title="Registered repositories"
      >
        <FolderGit2 size={11} />
        {status.repoCount} repos
      </span>
    </footer>
  );
}

/** Loading skeleton mirroring the bar's layout: activity pill left, count right. */
function StatusBarSkeleton() {
  return (
    <>
      <span className="inline-flex items-center gap-1.5 min-w-0">
        <Skeleton className="h-3.5 w-44 rounded-full" />
      </span>
      <span className="flex-1" />
      <Skeleton className="h-3.5 w-16 rounded-full" />
    </>
  );
}

/** Error state: the snapshot is unavailable — inline note with a retry action. */
function StatusBarError({ onRetry }: { onRetry: () => void }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5" role="alert">
      <CircleAlert size={12} className="shrink-0 text-destructive" />
      <span className="truncate">Status unavailable</span>
      <button
        type="button"
        onClick={onRetry}
        className="shrink-0 underline underline-offset-2 transition-colors hover:text-foreground"
      >
        retry
      </button>
    </span>
  );
}
