import { Pencil, Play, RotateCcw } from "lucide-react";
import type { NodeAction } from "@/modules/nodeStatus/types/nodeAction";
import { START_VIEW_CTA_ACTION } from "../constants/startViewCta";
import { START_VIEW_PHASE } from "../constants/startViewPhases";
import type { StartViewPhase } from "../constants/startViewPhases";

type StartViewActionsInput = {
  phase: StartViewPhase;
  actionPending: boolean;
  hasFields: boolean;
  startLabel: string;
  editLabel: string;
  start: () => void;
  open: () => void;
};

/** The Start panel's CTA actions and their dispatch, derived from the phase. */
export function buildStartViewActions({
  phase,
  actionPending,
  hasFields,
  startLabel,
  editLabel,
  start,
  open,
}: StartViewActionsInput): {
  actions: NodeAction[];
  onAction: (actionId: string) => void;
} {
  const failed = phase === START_VIEW_PHASE.FAILED;
  const canStart = (phase === START_VIEW_PHASE.AWAITING || failed) && !actionPending;

  const primaryAction: NodeAction = {
    id: START_VIEW_CTA_ACTION.START,
    label: startLabel,
    icon: failed ? RotateCcw : Play,
    disabled: !canStart,
    loading: actionPending,
  };
  const editAction: NodeAction = {
    id: START_VIEW_CTA_ACTION.EDIT_VALUES,
    label: editLabel,
    icon: Pencil,
    variant: "outline",
    disabled: !canStart,
  };

  const handleCtaAction = (actionId: string) => {
    if (actionId === START_VIEW_CTA_ACTION.START) {
      start();
      return;
    }
    if (actionId === START_VIEW_CTA_ACTION.EDIT_VALUES) {
      open();
    }
  };

  return {
    actions: hasFields ? [primaryAction, editAction] : [primaryAction],
    onAction: handleCtaAction,
  };
}
