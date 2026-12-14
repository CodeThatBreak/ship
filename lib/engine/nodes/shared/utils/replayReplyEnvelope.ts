import 'server-only';

import { NODE_RUN_STATUS } from '../../../../../constants/flow';
import type { NodeRow } from '../../../../db/rows';
import type { AgentRunResult } from '../../../ports/agentPort';
import { AgentReplySignal } from '../agent/replyEnvelope/replyEnvelopeExports';
import { extractJson } from '../extractJson';
import type { FlowCtx } from '../runContext/types/flowContext';
import type { RecoveryResult } from '../types/recovery';
import type { RunOutcome } from '../types/runOutcome';
import { inputWaitEvent } from './applyInputWait';

/**
 * The shared replay branch for agent kinds' `recover()` (agent-converse-input-wait
 * §3.5, case R5): the process died in the window between agent-finish and the
 * hold transition — the recorded result IS the reply envelope, but the node
 * never landed its hold. Recovery replays the HOLD (the same `waiting`
 * outcome the live run built, through the kind's own `applyOutcome`), NOT
 * `manual` — the agent already asked its question and it must reach the
 * developer. This mirrors the plan turn's replay precedent: a recovered turn
 * replays what the agent actually said, never a synthetic failure.
 *
 * The recorded raw response is parsed through the same
 * `extractJson` → `AgentReplySignal.reported` seam the live validation used.
 * A result that is not a reply envelope returns null — the caller's
 * `recover()` falls through to its normal logic (the run may have finished
 * its real contract output instead; the hold must never shadow it).
 *
 * The hold batch itself (artifact, transition, chat message, event) is
 * `applyInputWait`'s job via the injected `applyOutcome` — the attempt token
 * is the recovery SNAPSHOT's (`node.attemptId`, T05), forwarded here so a
 * superseded recovery can never hold its successor.
 */
export const replayReplyEnvelope = async (args: {
  applyOutcome: (
    ctx: FlowCtx,
    outcome: RunOutcome,
    opts?: { note?: string; attemptId?: string | null; fenceSuperseded?: boolean }
  ) => Promise<RunOutcome>;
  ctx: FlowCtx;
  node: NodeRow;
  result: AgentRunResult;
  note: string;
  label: string;
}): Promise<RecoveryResult | null> => {
  const parsed = extractJson(args.result.result ?? '');
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const reply = AgentReplySignal.reported(parsed);
  if (reply == null) return null;
  const waiting: RunOutcome = {
    status: NODE_RUN_STATUS.WAITING,
    output: {},
    event: inputWaitEvent(args.label),
    reply: reply.message,
  };
  await args.applyOutcome(args.ctx, waiting, {
    note: args.note,
    attemptId: args.node.attemptId,
    fenceSuperseded: args.node.attemptId != null,
  });
  return { kind: 'recovered' };
};
