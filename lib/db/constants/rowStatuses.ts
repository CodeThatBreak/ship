import 'server-only';

/**
 * Status vocabularies mirroring the PG enums in `prisma/schema.prisma`.
 * Each closed set is the single source of truth for its column: the zod row
 * schemas (`lib/db/rows.ts`) validate against it and engine call sites use
 * the named constants, never raw literals (AGENTS §2.7).
 */

export const FLOW_STATUSES = ['active', 'done', 'failed', 'skipped'] as const;
export type FlowRowStatus = (typeof FLOW_STATUSES)[number];

export const FLOW_KINDS = ['sdlc'] as const;
export type FlowKindRow = (typeof FLOW_KINDS)[number];

export const NODE_STATUSES = [
  'pending',
  'waiting',
  'running',
  'awaiting_approval',
  'approved',
  'done',
  'failed',
  'skipped',
] as const;
export type NodeStatus = (typeof NODE_STATUSES)[number];

export const ARTIFACT_STATUSES = ['draft', 'approved', 'superseded'] as const;
export type ArtifactStatus = (typeof ARTIFACT_STATUSES)[number];

export const COMMENT_STATUSES = ['open', 'resolving', 'resolved', 'wontfix'] as const;
export type CommentStatus = (typeof COMMENT_STATUSES)[number];

export const PLAN_STEP_STATUSES = ['pending', 'done'] as const;
export type PlanStepStatus = (typeof PLAN_STEP_STATUSES)[number];

export const BRANCH_STATUSES = ['pending', 'building', 'awaiting_approval', 'approved', 'failed', 'done'] as const;
export type BranchStatus = (typeof BRANCH_STATUSES)[number];

export const RUN_STATUSES = ['running', 'finished', 'error', 'cancelled'] as const;
export type RunRowStatus = (typeof RUN_STATUSES)[number];

export const JOB_KINDS = [
  'webhook_delivery',
  'schedule_fire',
  'wait_fire',
  'cancel',
  'mr_create',
  'edge_advance',
  'flow_start',
] as const;
export type JobKindRow = (typeof JOB_KINDS)[number];

export const JOB_STATUSES = ['queued', 'claimed', 'done', 'failed'] as const;
export type JobRowStatus = (typeof JOB_STATUSES)[number];

export const SANDBOX_STATUSES = ['provisioning', 'running', 'destroying', 'done', 'failed'] as const;
export type SandboxRowStatus = (typeof SANDBOX_STATUSES)[number];

/**
 * Derive the UPPER_SNAKE-keyed const object (`RUN_STATUS.RUNNING`, …) from a
 * status array above, so the array stays the one declaration per family and
 * engine const objects are projections of it (T36) — adding a PG status to
 * an array automatically adds the named constant (and the coverage test
 * fails until the PG enum mirrors it, and vice versa).
 */
export function upperKeyedStatus<T extends readonly string[]>(
  values: T
): { readonly [K in T[number] as Uppercase<K>]: K } {
  return Object.fromEntries(values.map(v => [v.toUpperCase(), v])) as {
    readonly [K in T[number] as Uppercase<K>]: K;
  };
}
