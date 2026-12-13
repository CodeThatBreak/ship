import 'server-only';

import { flowStartPayloadSchema } from './schemas/jobPayloads';
import type { FlowStartEngine, JobRecord } from './types/job';

/**
 * FlowStartHandler — re-drives a claimed `flow_start` job (T06): the sweep
 * half of the flow-start journal. The raw entry walk (`startNow`) only
 * starts still-`pending` entry nodes whose joins are satisfied, so a
 * replay after a partial first attempt (some entries already running)
 * converges instead of duplicating work. A throw (missing graph, DB
 * error) requeues with backoff through the sweep's fenced fail; past the
 * attempt cap the job lands `failed` with a typed event on the flow —
 * a failed start is surfaced, never silently left with entry nodes
 * `pending`.
 *
 * Must never: swallow a malformed payload, or dispatch through the
 * journaled `start` door (that re-enqueues the intent being fulfilled).
 */
export class FlowStartHandler {
  constructor(private readonly engine: FlowStartEngine) {}

  async handle(job: JobRecord): Promise<void> {
    const parsed = flowStartPayloadSchema.safeParse(job.payload);
    if (!parsed.success) {
      throw new Error(`flow_start payload failed validation: ${parsed.error.message}`);
    }
    await this.engine.startNow(parsed.data.flowId);
  }
}
