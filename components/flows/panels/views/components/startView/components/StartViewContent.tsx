'use client';

import { useCallback } from 'react';
import { AlertTriangle, CheckCircle2, Play, ShieldCheck } from 'lucide-react';
import { NodeActionState } from '@/modules/nodeStatus/components/NodeActionState';
import { StartPublishedVariables } from '../../StartPublishedVariables';
import {
  START_VIEW_CTA_ACTION,
  type StartViewCtaAction,
} from '../constants/startViewCta';
import { START_VIEW_PHASE } from '../constants/startViewPhases';
import type { StartViewContentProps } from '../types/startViewComponents';

function assertStartViewCtaAction(actionId: string): StartViewCtaAction {
  if (
    actionId === START_VIEW_CTA_ACTION.START ||
    actionId === START_VIEW_CTA_ACTION.EDIT_VALUES
  ) {
    return actionId;
  }
  throw new Error(`Unsupported Start view action: ${actionId}`);
}

function assertNeverPhase(phase: never): never {
  throw new Error(`Unhandled Start view phase: ${String(phase)}`);
}

type AwaitingCopyInput = Pick<
  StartViewContentProps,
  'approvalStart' | 'needsInput' | 'missingRequiredCount' | 'fieldCount'
>;

function getAwaitingCopy({
  approvalStart,
  needsInput,
  missingRequiredCount,
  fieldCount,
}: AwaitingCopyInput): { heading: string; description: string } {
  if (fieldCount === 0) {
    return approvalStart
      ? {
          heading: 'Ready for approval',
          description: 'No start values are required. Approve to start the flow.',
        }
      : {
          heading: 'Ready to start',
          description: 'No start values are required. Start the flow when you are ready.',
        };
  }

  if (needsInput) {
    if (missingRequiredCount > 0) {
      return {
        heading: 'Start values needed',
        description: `${missingRequiredCount} required ${missingRequiredCount === 1 ? 'value is' : 'values are'} needed before this flow can start.`,
      };
    }
    return {
      heading: 'Review start values',
      description: "One or more saved values don't match the start contract. Review them before starting.",
    };
  }

  const readiness = fieldCount === 1 ? 'value is' : 'values are';
  if (approvalStart) {
    return {
      heading: 'Ready for approval',
      description: `${fieldCount} start ${readiness} ready. Approve to start the flow, or edit the values first.`,
    };
  }
  return {
    heading: 'Ready to start',
    description: `${fieldCount} start ${readiness} ready. Start now, or edit the values first.`,
  };
}

export function StartViewContent({
  phase,
  approvalStart,
  needsInput,
  missingRequiredCount,
  fieldCount,
  actions,
  onAction,
  output,
  nodeKey,
}: StartViewContentProps) {
  const handleAction = useCallback(
    (actionId: string) => onAction(assertStartViewCtaAction(actionId)),
    [onAction],
  );

  switch (phase) {
    case START_VIEW_PHASE.AWAITING: {
      const { heading, description } = getAwaitingCopy({
        approvalStart,
        needsInput,
        missingRequiredCount,
        fieldCount,
      });
      return (
        <NodeActionState
          icon={approvalStart ? ShieldCheck : Play}
          tone="default"
          heading={heading}
          description={description}
          actions={actions}
          onAction={handleAction}
        />
      );
    }
    case START_VIEW_PHASE.FAILED:
      return (
        <NodeActionState
          icon={AlertTriangle}
          tone="error"
          heading="Start failed"
          description="The start contract wasn't satisfied. Review your values and try again."
          actions={actions}
          onAction={handleAction}
        />
      );
    case START_VIEW_PHASE.PUBLISHED:
      return <StartPublishedVariables output={output} nodeKey={nodeKey} />;
    case START_VIEW_PHASE.COMPLETED:
      return (
        <NodeActionState
          icon={CheckCircle2}
          tone="success"
          heading="Flow started"
          description="No values were published. Downstream steps continue without start variables."
        />
      );
    case START_VIEW_PHASE.INACTIVE:
      return null;
    default:
      return assertNeverPhase(phase);
  }
}
