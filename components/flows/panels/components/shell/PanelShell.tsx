'use client';
import { cva } from 'class-variance-authority';
import type { FlowData, Node } from '@/types/flow';
import { ScrollArea } from '@/components/ui/scroll-area';
import { PanelShellHeader } from './PanelShellHeader';
import { PanelShellNotices } from './PanelShellNotices';
import { useNodePanel } from '../../context';
import { isAgenticNode } from '../../utils/isAgenticNode';

export type PanelContentVariant = 'default' | 'fullBleed' | 'centered';

const contentVariants = cva('', {
  variants: {
    contentVariant: {
      default: 'px-5 py-4',
      fullBleed: null,
      centered: 'flex h-full min-h-0 flex-col px-5 py-4',
    },
  },
  defaultVariants: {
    contentVariant: 'default',
  },
});

/**
 * Shared panel layout matching the Plan panel: a sticky header (title, status,
 * cost, actions), a scrollable body, and a fixed footer for the node's
 * primary actions. Every non-plan node renders through this so the cockpit
 * feels like one consistent surface.
 */
export function PanelShell({
  node,
  headerEnd,
  runningLabel = 'Agent is working…',
  runningActionLabel = 'Stop agent',
  failedRetryLabel = 'Retry',
  actionRetryLabel = 'Retry',
  forceRunningState = false,
  hideRunningState = false,
  footer,
  children,
  flow,
  hideFailed,
  hideCost,
  contentVariant = 'default',
}: {
  node: Node;
  /** when given, the waiting-state banner shows the node's hook endpoint (Phase 4B) */
  flow?: FlowData;
  headerEnd?: React.ReactNode;
  /** headline shown while the node is running (PlanView-style centered state) */
  runningLabel?: string;
  /** verb label for the shell's cancel action */
  runningActionLabel?: string;
  /** panel-specific wording for replaying a failed node's last input */
  failedRetryLabel?: string;
  /** panel-specific wording for retrying the last failed panel action */
  actionRetryLabel?: string;
  /** refinable gates can still need their own running/cancel surface */
  forceRunningState?: boolean;
  /** the panel renders its own live run state (VerifyView) — suppress the
   *  generic centered "is running" block so the two never duplicate */
  hideRunningState?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
  /** start nodes surface their own centered failed state */
  hideFailed?: boolean;
  /** nodes whose usage/cost is already shown in a tab hide the header cost tooltip */
  hideCost?: boolean;
  /** body layout: padded, edge-to-edge, or a centered child state */
  contentVariant?: PanelContentVariant;
}) {
  const { actionPending, flow: contextFlow } = useNodePanel();
  const cockpitFlow = flow ?? contextFlow;
  const showRunningState = (forceRunningState || !isAgenticNode(node)) && !hideRunningState;

  const contentClassName = contentVariants({ contentVariant }) || undefined;

  return (
    <div className="flex flex-col h-full min-h-0">
      <PanelShellHeader node={node} hideCost={hideCost} headerEnd={headerEnd} />

      {/* scrollable content */}
      <ScrollArea className="flex-1">
        <div className={contentClassName}>
          <PanelShellNotices
            node={node}
            cockpitFlow={cockpitFlow}
            hideFailed={hideFailed}
            showRunningState={showRunningState}
            runningLabel={runningLabel}
            runningActionLabel={runningActionLabel}
            failedRetryLabel={failedRetryLabel}
            actionRetryLabel={actionRetryLabel}
            fullBleed={contentVariant === 'fullBleed'}
          />
          {children}
        </div>
      </ScrollArea>

      {/* fixed footer */}
      {footer && (
        <div
          className={`flex items-center gap-3 px-5 py-3 border-t border-border shrink-0 flex-wrap${actionPending ? ' opacity-60 pointer-events-none' : ''}`}
          aria-busy={actionPending}
        >
          {footer}
        </div>
      )}
    </div>
  );
}
