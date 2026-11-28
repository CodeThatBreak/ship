"use client";

import { NODE_TRIGGER_TYPE } from "@/constants/flow";
import { startActionCopy } from "../../../utils/startAction";
import { START_VIEW_CONTENT_VARIANT, START_VIEW_PHASE } from "../constants/startViewPhases";
import type { StartViewModel } from "../types/startView";
import { buildStartViewActions } from "../utils/startViewActions";
import { getStartViewPhase } from "../utils/startViewPhase";
import { useStartValuesDialog } from "./useStartValuesDialog";

/**
 * Composition root for the Start panel: derives the phase from the node's
 * status, then assembles copy, CTA actions, body content, and dialog props
 * from the dialog controller.
 */
export function useStartView(): StartViewModel {
  const { controller, dialogProps } = useStartValuesDialog();
  const { node, flow, fields, actionPending, needsInput, missingRequiredCount, start, open } =
    controller;

  const output = node.output ?? {};
  const phase = getStartViewPhase(node.status, Object.keys(output).length > 0);
  const approvalStart = node.trigger?.type === NODE_TRIGGER_TYPE.APPROVAL;
  const copy = startActionCopy({
    actionPending,
    failed: phase === START_VIEW_PHASE.FAILED,
    needsInput,
    missingRequiredCount,
    fieldCount: fields.length,
    approvalStart,
  });
  const { actions, onAction } = buildStartViewActions({
    phase,
    actionPending,
    hasFields: fields.length > 0,
    startLabel: copy.startLabel,
    editLabel: copy.editLabel,
    start,
    open,
  });

  return {
    node,
    flow,
    contentVariant: START_VIEW_CONTENT_VARIANT[phase],
    content: {
      phase,
      approvalStart,
      heading: copy.heading,
      description: copy.description,
      actions,
      onAction,
      output,
      nodeKey: node.nodeKey,
    },
    dialogProps: {
      ...dialogProps,
      startLabel: copy.dialogStartLabel,
      title: copy.dialogTitle,
      description: copy.dialogDescription,
    },
  };
}
