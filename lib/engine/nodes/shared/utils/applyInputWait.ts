import 'server-only';

import { ARTIFACT_KIND } from '../../../constants/vocabulary';
import type { NodeRow } from '../../../../db/rows';
import type { NodeSupport } from '../nodeSupport';
import type { FlowCtx } from '../runContext/types/flowContext';
import type { RunOutcome } from '../types/runOutcome';
import { persistRunUsage } from '../nodeOutcomeUsage';
import { persistRunTranscript } from '../nodeOutcomeTranscript';

/** The opts the hold branch forwards — the recovery note and the run's
 *  attempt token (the caller's `applyOutcome` already resolved the fallback
 *  to the node row's token). */
interface InputWaitOpts {
  note?: string;
  attemptId?: string | null;
}

/** The hold's lifecycle event wording — shared by the live hold branch
 *  (`AgentRunNode.execute()`) and the restart replay (`replayReplyEnvelope`)
 *  so the two sites cannot drift. Tests pin the exact string. */
export const inputWaitEvent = (label: string): string => `${label} asked the developer`;

/**
 * The durable input hold (agent-converse-input-wait §3.3, Invariants 7/F2):
 * a `waiting` run outcome parks the node at `waiting` with no deadline until
 * a chat answer re-claims it. A hold is NOT a success — the approval gate is
 * never consulted (a hold must not normalize to `awaiting_approval`) and no
 * output exists yet, so the node's `output` column stays untouched.
 *
 * ONE hold batch (the terminal batch's sibling; a crash leaves no partial
 * state): the `input_request` artifact (content = the reply-message JSON,
 * meta = the attempt token when the run holds one), the `agentInputWait`
 * transition — attempt-fenced when the run holds a token, from-set fenced
 * otherwise, never patching `wait_until` (the transition's SET clears it,
 * the hold is indefinite) — the assistant chat message, the lifecycle event
 * (the recovery note appended, the terminal path's convention), and the
 * run's `usage`/`transcript` side-channels.
 *
 * Extracted from `NodeDefinition.applyOutcome` (the `failOutputContract`
 * precedent — the base class stays shrink-only, §12); any caller with the
 * same shape shares this one hold path.
 */
export const applyInputWait = async (
  support: NodeSupport,
  ctx: FlowCtx,
  node: NodeRow,
  outcome: RunOutcome,
  opts?: InputWaitOpts
): Promise<RunOutcome> => {
  const attemptId = opts?.attemptId ?? null;
  await support.transaction(async tx => {
    await support.saveArtifact(
      node.id,
      ctx.flow.id,
      ARTIFACT_KIND.INPUT_REQUEST,
      JSON.stringify({ message: outcome.reply }),
      attemptId ? { attemptId } : undefined,
      undefined,
      tx
    );
    if (attemptId) {
      await support.applyTransitionFenced({
        flowId: ctx.flow.id,
        nodeKey: node.nodeKey,
        nodeId: node.id,
        attemptId,
        key: 'agentInputWait',
        tx,
      });
    } else {
      await support.applyTransition(ctx.flow.id, node.nodeKey, 'agentInputWait', { tx });
    }
    await support.addNodeMessage(ctx.flow.id, node.nodeKey, outcome.reply);
    const event = opts?.note ? `${outcome.event} (${opts.note})` : outcome.event;
    await support.emitLifecycle(ctx.flow.id, node.id, event, outcome.eventData, tx);
    if (outcome.usage) {
      await persistRunUsage(ctx.flow.id, node.id, outcome.usage, tx);
    }
    if (outcome.transcript) {
      await persistRunTranscript(ctx.flow.id, node.id, outcome.transcript, tx);
    }
  });
  return { ...outcome };
};
