import 'server-only';

import { EDGE_ADVANCE_MODE } from './constants/jobVocabulary';
import { edgeAdvancePayloadSchema } from './schemas/jobPayloads';
import type { EdgeAdvanceEngine, JobRecord } from './types/job';
import type { TriggerSource } from '../triggers/types/triggerGateway';

/**
 * EdgeAdvanceHandler — re-drives a claimed `edge_advance` job (T06): the
 * sweep half of the post-terminal journal. The mode names the raw
 * follow-on to replay; the raw methods re-read durable state (node
 * status, artifact, live MR job) and are idempotent, so a replay after a
 * partial first attempt converges instead of double-applying. A throw
 * requeues the job with backoff through the sweep's fenced fail — past
 * the attempt cap the job lands `failed` with a typed event on the flow,
 * never a silent strand.
 *
 * Must never: dispatch through the journaled doors (that re-enqueues the
 * intent being fulfilled), or swallow a malformed payload.
 */
export class EdgeAdvanceHandler {
  constructor(private readonly engine: EdgeAdvanceEngine) {}

  async handle(job: JobRecord): Promise<void> {
    const parsed = edgeAdvancePayloadSchema.safeParse(job.payload);
    if (!parsed.success) {
      throw new Error(`edge_advance payload failed validation: ${parsed.error.message}`);
    }
    const { flowId, nodeKey, mode, source } = parsed.data;
    switch (mode) {
      case EDGE_ADVANCE_MODE.POST_TERMINAL:
        await this.engine.runPostTerminal(flowId, nodeKey, source as TriggerSource | undefined);
        return;
      case EDGE_ADVANCE_MODE.ADVANCE:
        await this.engine.advanceEdges(flowId, nodeKey);
        return;
      case EDGE_ADVANCE_MODE.AFTER_APPROVAL:
        await this.engine.dispatchAfterApproval(flowId, nodeKey);
        return;
    }
  }
}
