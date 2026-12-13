'use client';
import { useState } from 'react';
import { Check, ChevronRight, Loader2, X } from 'lucide-react';
import { cn } from 'cn';
import { ActivityRow } from '@/components/flows/panels/components/activityRow/ActivityRow';
import type { LiveLogsState } from '@/components/flows/panels/components/activityRow/types/activityRow';
import { useNodePanel } from '@/components/flows/panels/context';
import { FLOW_STATUS, isTerminalFlowStatus } from '@/constants/flow';
import { hasWorktreeActivity, worktreeFactsOf } from '../utils/worktreeFacts';
import { worktreeActivitiesOf, worktreeStatusOf } from '../utils/worktreeStep';
import type { WorktreeStepStatus } from '../types/worktreeFacts';

/** The step node's status circle — the verify timeline's visual language. */
const StepNode = ({ status }: { status: WorktreeStepStatus }) => {
  const base = 'relative z-10 flex w-5 h-5 items-center justify-center rounded-full border bg-background shrink-0';
  if (status === 'done') {
    return (
      <span className={cn(base, 'border-primary bg-primary text-primary-foreground')}>
        <Check className="w-3 h-3" strokeWidth={3} />
      </span>
    );
  }
  if (status === 'active') {
    return (
      <span className={cn(base, 'border-primary text-primary')}>
        <Loader2 className="w-3 h-3 animate-spin" />
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className={cn(base, 'border-destructive bg-destructive text-white')}>
        <X className="w-3 h-3" strokeWidth={3} />
      </span>
    );
  }
  return <span className={cn(base, 'border-dashed border-muted-foreground/50')} />;
};

const Chevron = ({ open }: { open: boolean }) => (
  <ChevronRight
    className="w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-150"
    style={{ transform: open ? 'rotate(90deg)' : 'none' }}
    aria-hidden
  />
);

/**
 * The shared worktree step card (§2.4 — the verify panel's worktree stage,
 * promoted once every worktree-running node needed it): the ensure's phase
 * tracker — setup, dep setup, the deps outcome, and the failure rows — for
 * agent, build, script, resolve and any other node that ensures the flow's
 * worktree. Self-gating: a node whose feed carries no worktree-group activity
 * renders nothing, so panels for worktree-free nodes (plan, start, pipeline)
 * are untouched. VerifyView opts out — its timeline integrates the step.
 */
export function WorktreeStepCard({ liveLogs = null }: { liveLogs?: LiveLogsState | null }) {
  const { node, events } = useNodePanel();
  const nodeEvents = events.filter(e => e.nodeId === node.id);
  if (!hasWorktreeActivity(nodeEvents)) return null;

  const facts = worktreeFactsOf(nodeEvents);
  const running = node.status === FLOW_STATUS.RUNNING;
  const terminal = node.status === FLOW_STATUS.FAILED || isTerminalFlowStatus(node.status);
  const status = worktreeStatusOf(facts, running, terminal, facts.readyAt != null);
  const rows = worktreeActivitiesOf(nodeEvents, { terminal });
  // running and failed stages start expanded (the design's default-open rule),
  // as does a card carrying the non-fatal deps failure — the user asked to
  // see where things went wrong without hunting for a collapsed row
  const startsOpen = status === 'active' || status === 'failed' || facts.depsFailure != null;
  // the `key` reset rule (§2.6) re-evaluates the open state when it changes
  return <WorktreeStepCardView key={startsOpen ? 'open' : 'closed'} status={status} startsOpen={startsOpen} rows={rows} liveLogs={liveLogs} />;
}

const WorktreeStepCardView = ({
  status,
  startsOpen,
  rows,
  liveLogs,
}: {
  status: WorktreeStepStatus;
  startsOpen: boolean;
  rows: ReturnType<typeof worktreeActivitiesOf>;
  liveLogs: LiveLogsState | null;
}) => {
  const [open, setOpen] = useState(startsOpen);
  return (
    <div className="mb-3.5">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="flex w-full items-center gap-2 text-left rounded hover:bg-muted/40 px-1 py-1"
        aria-expanded={open}
      >
        <StepNode status={status} />
        <span
          className={cn(
            'text-[13px] font-medium',
            status === 'pending' || status === 'skipped' ? 'text-muted-foreground' : 'text-foreground'
          )}
        >
          Worktree setup
        </span>
        <span className="text-[11px] text-muted-foreground">
          {rows.length} {rows.length === 1 ? 'item' : 'items'}
        </span>
        <span className="flex-1" />
        <Chevron open={open} />
      </button>
      {open && (
        <div className="mt-1 divide-y divide-border/40">
          {rows.map(a => (
            <ActivityRow key={a.id} a={a} liveLogs={a.stream ? liveLogs : null} />
          ))}
        </div>
      )}
    </div>
  );
};
