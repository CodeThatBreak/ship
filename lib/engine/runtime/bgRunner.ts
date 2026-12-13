import 'server-only';

import { db } from '../../db/app';
import { RunSupersededError } from '../errors/runSupersededError';
import type { EngineParts } from '../../composition/container';
import { moduleLogger } from '../../logging/logger';

const logger = moduleLogger('bg-runner');

/**
 * BgRunner — the engine's fire-and-forget runner for stage/step background
 * work: an error emits the typed event, fails the node through the
 * authority's declared `stageError` transition (`failFromRunning`), and
 * clears the attempt registry in the `finally` — the failure never propagates
 * to the caller that scheduled the work.
 *
 * Invariants: a superseded run is swallowed silently (the winner of the race
 * already owns the node); the attempt token is cleared against the node's
 * CURRENT attempt_id (a retry that re-claimed mid-flight keeps its token).
 *
 * T05: the attempt token is captured when the background work is SCHEDULED
 * (bg is called immediately after the claim that stamped it), and the
 * `stageError` fail is fenced on that captured token — a cancelled run's
 * late rejection maps to `RunSupersededError` and is swallowed quietly,
 * never failing the retried attempt. A lost fence also suppresses the
 * error event (the successor owns the node's story now).
 *
 * Must never: run work inline (always fire-and-forget), or swallow a
 * non-superseded error without the event + terminal fail.
 */
export class BgRunner {
  constructor(
    private readonly parts: EngineParts,
    private readonly touch: (flowId: string) => Promise<void>
  ) {}

  run(
    flowId: string,
    nodeKey: string | null,
    fn: () => Promise<void>,
    /** The run's held attempt token when the caller captured one at claim
     *  time; omitted, the token is read from the node row as the work starts
     *  (bg is scheduled synchronously after its claim). */
    attemptId?: string | null
  ): void {
    void (async () => {
      // T05: capture the attempt token BEFORE the work runs — this is the
      // fence the eventual `stageError` is fired against. A read failure
      // degrades to the unfenced form (the node may not exist yet).
      let capturedAttemptId: string | null = attemptId ?? null;
      if (capturedAttemptId == null && nodeKey) {
        try {
          const nodeIdAtStart = await this.parts.nodeStore.idOf(flowId, nodeKey);
          if (nodeIdAtStart) {
            capturedAttemptId =
              (
                await db.prisma.node.findUnique({
                  where: { id: nodeIdAtStart },
                  select: { attemptId: true },
                })
              )?.attemptId ?? null;
          }
        } catch {
          capturedAttemptId = null;
        }
      }
      try {
        await fn();
      } catch (e: unknown) {
        if (e instanceof RunSupersededError) return;
        // the failure REPORT itself can fail (DB down, node already gone) —
        // contain it so the background task never rejects
        try {
          const msg = e instanceof Error ? e.message : String(e);
          if (nodeKey && capturedAttemptId) {
            // fenced fail FIRST: a lost fence (superseded mid-run) throws
            // RunSupersededError here and the whole report is swallowed
            await this.parts.transitions.failFromRunning(flowId, nodeKey, capturedAttemptId);
            await this.parts.events.error(flowId, nodeKey, msg, { nodeKey });
          } else {
            await this.parts.events.error(flowId, nodeKey, msg, { nodeKey });
            if (nodeKey) {
              await this.parts.transitions.failFromRunning(flowId, nodeKey);
            }
          }
        } catch (reportError: unknown) {
          if (reportError instanceof RunSupersededError) return;
          this.logBackgroundFailure('failed to record the run failure', flowId, nodeKey, reportError);
        }
      } finally {
        try {
          if (nodeKey) {
            const nodeId = await this.parts.nodeStore.idOf(flowId, nodeKey);
            if (nodeId) {
              const attemptId = (
                await db.prisma.node.findUnique({
                  where: { id: nodeId },
                  select: { attemptId: true },
                })
              )?.attemptId;
              this.parts.attemptRegistry.clear(nodeId, attemptId);
            }
          }
          await this.touch(flowId);
        } catch (cleanupError: unknown) {
          this.logBackgroundFailure('failed to clear the attempt / touch the flow', flowId, nodeKey, cleanupError);
        }
      }
    })();
  }

  private logBackgroundFailure(what: string, flowId: string, nodeKey: string | null, e: unknown): void {
    logger.error({ err: e, flowId, nodeKey: nodeKey ?? '-' }, what);
  }
}
