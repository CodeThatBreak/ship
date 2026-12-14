import 'server-only';

import type { JobKind, JobStatus } from '../constants/jobVocabulary';
import type { FlowCtx } from '../../../nodes/shared/runContext/types/flowContext';
import type { EngineNodeStatus } from '../../../constants/nodeStatus';
import type { TransitionKey } from '../../transitions/types/transitions';
import type { TriggerSource } from '../../triggers/types/triggerGateway';

/** What a webhook dispatch did — the routes echo it, the worker sweep ignores it. */
export type WebhookDispatchResult = {
  startedFlowId?: string;
  resumedNodeKey?: string;
};

/**
 * One `jobs` row, camelCase-mapped (step 03). `payload` is validated at the
 * boundary against the kind's schema in `../schemas/jobPayloads.ts` — raw
 * payloads never flow into a dispatcher unvalidated.
 */
export type JobRecord = {
  id: string;
  kind: JobKind;
  flowId: string | null;
  payload: unknown;
  status: JobStatus;
  leaseUntil: Date | null;
  attempts: number;
  dedupKey: string | null;
  runAt: Date;
};

/** What a dispatcher receives: the claimed row with its validated payload. */
export type ClaimedJob<P> = {
  job: JobRecord;
  payload: P;
};

/**
 * Dispatch table the job sweep consults: one handler per job kind that has a
 * dispatcher in this process. Kinds without a registered handler are never
 * claimed (their rows sit queued until the owning step registers one).
 */
export type JobHandlers = Partial<Record<JobKind, (job: JobRecord) => Promise<unknown>>>;

/**
 * The inline dispatch envelope's input (`JobQueue.dispatchInline`, T35): the
 * write-ahead job the envelope enqueues, plus the handler it runs under the
 * claim. `handler` receives the claimed job row (its `attempts` is the lease
 * token handlers that complete inside a persist transaction need).
 *
 * The two failure/completion knobs exist only to preserve the semantics the
 * six pre-envelope copies already had — they are NOT new policy:
 *  - `reviveDeduped` (default false): a deduplicated enqueue re-arms the live
 *    queued row (`reviveForRetry`) for an immediate in-request retry instead
 *    of deferring (the `create_change_request` verb's "Open PR" click).
 *  - `completion` (default `'envelope'`): `'handler'` leaves completion to
 *    the handler — the MR-create paths complete inside `create`'s persist
 *    transaction (`onPersist`), and the job must stay claimed on any path
 *    that never persists.
 *  - `onFailure` (default `'fail'`): `'leaveClaimed'` skips the fenced
 *    `fail()` — the error rethrows and the claim's lease expiry re-claims
 *    the job (the cancel journal's crash-window shape).
 */
export type DispatchInlineInput<T> = {
  kind: JobKind;
  flowId?: string | null;
  dedupKey?: string | null;
  payload?: unknown;
  handler: (job: JobRecord) => Promise<T>;
  reviveDeduped?: boolean;
  completion?: 'envelope' | 'handler';
  onFailure?: 'fail' | 'leaveClaimed';
};

/**
 * What an inline dispatch did. `failed` carries the queue's ownership verdict
 * from `fail()` (`requeued` with backoff / `failed` at the attempt cap /
 * `lost` to a newer claim) and the handler's original error — callers decide
 * whether to surface it (the verb rethrows) or answer with it (the webhook
 * routes' always-200 poison-delivery shape). `onFailure: 'leaveClaimed'`
 * never returns `failed`: it rethrows instead.
 */
export type DispatchInlineVerdict<T> =
  | { outcome: 'dispatched'; jobId: string; result: T }
  | { outcome: 'deduplicated'; jobId: string | null }
  | { outcome: 'failed'; jobId: string; delivery: 'requeued' | 'failed' | 'lost'; error: unknown };

/** Supervision knobs for a heartbeat-wrapped dispatch (tests shrink both). */
export type LeaseHeartbeatOptions = {
  heartbeatMs?: number;
  /** When set, the work is abandoned (and the caller fails/commits the job
   *  through the fenced path) once this budget lapses. */
  timeoutMs?: number;
};

/** `sweepDue` knobs — default to the JOB_LIMITS budgets. */
export type SweepOptions = LeaseHeartbeatOptions;

/**
 * The engine surface the MR-create handler needs — injected via the
 * constructor (dependency inversion) instead of importing the flowEngine
 * pin: the handler sits in the class module's import graph
 * (flowEngine/flowEngine.ts → sdlcChain → here), so a module-scope import
 * of the pin would re-close the singleton cycle and read the const before
 * its initialization (TDZ: "FlowEngine is not a constructor").
 */
export type MrCreateEngine = {
  ctx(flowId: string): Promise<FlowCtx>;
  emitMrFailed(flowId: string, nodeKey: string | null, message: string, data?: Record<string, unknown>): Promise<void>;
  setNodeStatus(
    flowId: string,
    nodeKey: string,
    key: TransitionKey,
    opts?: { toStatus?: EngineNodeStatus; patch?: Record<string, unknown>; detail?: string }
  ): Promise<boolean>;
};

/**
 * What a `runFix` callback resolves to — the creation coordinates the
 * MR-create handler parsed out of the payload, so both dispatch paths (the
 * chain's inline claim and the poller's re-claim) wire the same commit-fix
 * run. `approvalRequired` is the enqueue-time gate snapshot: the commit-fix
 * handback restores `approved` when on, `done` when off.
 */
/**
 * The engine surface the edge-advance sweep handler drives (T06) — the RAW
 * (unjournaled) follow-ons: re-driving through the journaled doors would
 * re-enqueue the very intent being fulfilled. FlowEngine satisfies it.
 */
export type EdgeAdvanceEngine = {
  /** the raw post-terminal dispatch (effects, else the edge walk) */
  runPostTerminal(flowId: string, nodeKey: string, source?: TriggerSource): Promise<void>;
  /** the raw template edge walk from a node */
  advanceEdges(flowId: string, nodeKey: string): Promise<void>;
  /** the raw after-approval dispatch (effects, else the release downstream) */
  dispatchAfterApproval(flowId: string, nodeKey: string): Promise<void>;
};

/** The engine surface the flow-start sweep handler drives (T06): the raw
 *  entry walk (no journaling — the claimed job IS the journal). */
export type FlowStartEngine = {
  startNow(flowId: string): Promise<void>;
};

export type MrCreateFixTarget = {
  flowId: string;
  buildKey: string;
  branch: string | null;
  maxAttempts: number;
  approvalRequired: boolean;
};
