import { Pencil, Play, RotateCcw } from 'lucide-react';
import type { NodeAction } from '@/modules/nodeStatus/types/nodeAction';
import { START_VIEW_CTA_ACTION } from '../constants/startViewCta';
import { START_VIEW_PHASE } from '../constants/startViewPhases';
import type { StartViewPhase } from '../constants/startViewPhases';

type StartViewActionsInput = {
  phase: StartViewPhase;
  actionPending: boolean;
  needsInput: boolean;
  missingRequiredCount: number;
  approvalStart: boolean;
  hasFields: boolean;
};

function getStartLabel({
  phase,
  actionPending,
  needsInput,
  missingRequiredCount,
  approvalStart,
  hasFields,
}: StartViewActionsInput): string {
  if (actionPending) return 'Starting…';
  if (phase === START_VIEW_PHASE.FAILED) return 'Start again';
  if (needsInput) {
    if (missingRequiredCount > 0) {
      return approvalStart ? 'Provide values & approve' : 'Provide values & start';
    }
    return approvalStart ? 'Review values & approve' : 'Review values & start';
  }
  if (approvalStart) return 'Approve & start';
  return hasFields ? 'Start with values' : 'Start flow';
}

/** The Start panel's CTA actions and their dispatch, derived from the phase. */
export function buildStartViewActions(input: StartViewActionsInput): NodeAction[] {
  const { phase, actionPending, hasFields } = input;
  const failed = phase === START_VIEW_PHASE.FAILED;
  const canStart = (phase === START_VIEW_PHASE.AWAITING || failed) && !actionPending;

  const primaryAction: NodeAction = {
    id: START_VIEW_CTA_ACTION.START,
    label: getStartLabel(input),
    icon: failed ? RotateCcw : Play,
    disabled: !canStart,
    loading: actionPending,
  };
  const editAction: NodeAction = {
    id: START_VIEW_CTA_ACTION.EDIT_VALUES,
    label: 'Edit values',
    icon: Pencil,
    variant: 'outline',
    disabled: !canStart,
  };

  return hasFields ? [primaryAction, editAction] : [primaryAction];
}
