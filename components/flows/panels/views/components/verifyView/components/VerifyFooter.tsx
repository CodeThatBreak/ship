'use client';
import { CheckCheck, GitMerge, Play, Settings2, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FLOW_ACTION } from '@/constants/flow';
import type { ActionPayload } from '../../../../context';
import { footerTextOf } from '../utils/verifyFooter';

/** The panel footer: the status sentence plus the node's actions
 *  (Run verification / Configure / Open PR / Approve / Stop), each shown
 *  only in its eligible state. */
export function VerifyFooter(args: {
  running: boolean;
  awaitingApproval: boolean;
  pending: boolean;
  manualStart: boolean;
  finished: boolean;
  reconfigurable: boolean;
  openPrVisible: boolean;
  activeStepTitle: string | null;
  actionPending: boolean;
  nodeKey: string;
  action: (verb: string, payload?: ActionPayload) => void;
  onRunVerification: () => void;
  onConfigure: () => void;
}) {
  const text = footerTextOf({
    running: args.running,
    awaitingApproval: args.awaitingApproval,
    pending: args.pending,
    manualStart: args.manualStart,
    finished: args.finished,
    activeStepTitle: args.activeStepTitle,
  });

  return (
    <>
      <span className="text-xs text-muted-foreground">{text}</span>
      <div className="flex-1" />
      {args.manualStart && (
        <Button disabled={args.actionPending} onClick={args.onRunVerification}>
          <Play size={13} /> Run verification
        </Button>
      )}
      {args.reconfigurable && (
        <Button variant="outline" onClick={args.onConfigure}>
          <Settings2 size={13} /> Configure
        </Button>
      )}
      {args.openPrVisible && (
        <Button
          variant="outline"
          onClick={() => args.action(FLOW_ACTION.CREATE_CHANGE_REQUEST, { nodeKey: args.nodeKey })}
        >
          <GitMerge size={13} /> Open PR
        </Button>
      )}
      {args.awaitingApproval && (
        <Button onClick={() => args.action(FLOW_ACTION.APPROVE_NODE, { nodeKey: args.nodeKey })}>
          <CheckCheck size={14} /> Approve
        </Button>
      )}
      {args.running && (
        <Button
          variant="outline"
          disabled={args.actionPending}
          onClick={() => args.action(FLOW_ACTION.CANCEL, { nodeKey: args.nodeKey })}
        >
          <Square size={12} /> Stop
        </Button>
      )}
    </>
  );
}
