import 'server-only';

import type { NodeRow } from '../../../../../db/rows';
import type { RunOutcome } from '../../../shared/nodeSharedExports';
import type { PlanMeta } from '../schema';

/**
 * Pure outcome shapers for the plan contract — no I/O, no state. The event
 * text and output blob produced here are the public contract the UI reads,
 * so any change is behavior-visible.
 */

/** Reads the model the turn was dispatched with from the node input, or null. */
export const readRunModel = (node: NodeRow): string | null => {
  const input = node.input as { model?: string | null } | null;
  if (!input || input.model == null) return null;
  return input.model;
};

/**
 * The whole-plan outcome: finished `done`, the output blob pointing at the
 * fresh artifact version (the dispatching model echoed when present), and the
 * lifecycle event naming the version and step count. The central approval
 * gate (`NodeDefinition.applyOutcome` + `NodeApprovalPolicy`) holds the
 * published plan when the flow's gate is on (node-trigger-approval-split
 * plan §4.1).
 */
export const planOutcome = (
  art: { id: string; version: number },
  planMeta: PlanMeta,
  stepCount: number,
  text: string,
  model: string | null
): RunOutcome => {
  const stepNote = stepCount ? ` · ${stepCount} steps` : '';
  return {
    status: 'done',
    output: {
      latestArtifact: art.id,
      version: art.version,
      ...(model != null ? { model } : {}),
      ...(planMeta.steps.length ? { steps: planMeta.steps } : {}),
    },
    event: `plan v${art.version} ready for review${stepNote}`,
    reply: text,
  };
};
