import { Pencil, Play, RotateCcw } from 'lucide-react';
import { START_VIEW_CTA_ACTION } from '../constants/startViewCta';
import { START_VIEW_PHASE } from '../constants/startViewPhases';
import type { StartViewPhase } from '../constants/startViewPhases';
import type { StartViewNodeAction } from '../types/startViewComponents';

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

/** The Start panel's CTA actions, derived from the phase. */
export function buildStartViewActions(input: StartViewActionsInput): StartViewNodeAction[] {
  const { phase, actionPending, hasFields } = input;
  if (phase !== START_VIEW_PHASE.AWAITING && phase !== START_VIEW_PHASE.FAILED) {
    return [];
  }

  const failed = phase === START_VIEW_PHASE.FAILED;
  const canStart = !actionPending;

  const primaryAction: StartViewNodeAction = {
    id: START_VIEW_CTA_ACTION.START,
    label: getStartLabel(input),
    icon: failed ? RotateCcw : Play,
    disabled: !canStart,
    loading: actionPending,
  };
  const editAction: StartViewNodeAction = {
    id: START_VIEW_CTA_ACTION.EDIT_VALUES,
    label: 'Edit values',
    icon: Pencil,
    variant: 'outline',
    disabled: !canStart,
  };

  return hasFields ? [primaryAction, editAction] : [primaryAction];
}
