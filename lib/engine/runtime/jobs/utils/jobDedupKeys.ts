import 'server-only';

import crypto from 'node:crypto';

/**
 * Dedup keys for the `jobs` table's write-ahead idempotency (Invariant 7).
 * A retried delivery or a re-swept schedule fire re-enqueues into the SAME
 * job row (`ON CONFLICT (dedup_key) DO NOTHING`) — the claim, not the insert,
 * decides who dispatches.
 */

/** A generic-hook delivery: one dispatch per `webhook-id` per hook. */
export const hookDeliveryDedupKey = (hookId: string, webhookId: string): string => `hook:${hookId}:${webhookId}`;

/** A GitLab webhook delivery: one dispatch per `X-Gitlab-Event-UUID`. */
export const gitlabDeliveryDedupKey = (eventUuid: string): string => `gitlab:${eventUuid}`;

/**
 * A GitLab delivery WITHOUT an `X-Gitlab-Event-UUID` header (older GitLab /
 * custom proxies): one dispatch per exact parsed body. A redelivery carries
 * byte-identical JSON, so its content hash collides with the live job row
 * and dedups instead of dispatching twice.
 */
export const gitlabSyntheticDeliveryDedupKey = (payload: unknown): string =>
  `gitlab:synthetic-${crypto.createHash('sha256').update(JSON.stringify(payload) ?? 'null').digest('hex')}`;

/** A template schedule fire: one job per (template, due instant). */
export const scheduleFireDedupKey = (templateId: string, fireAtMs: number): string =>
  `template:${templateId}:${fireAtMs}`;

/**
 * A cancel intent: one live finalize per node. `JobQueue.complete` frees
 * the key when the job lands done — including the handler's no-op early
 * return — so the same node can be cancelled again after a retry (T04).
 */
export const cancelDedupKey = (flowId: string, nodeKey: string): string => `cancel:${flowId}:${nodeKey}`;

/**
 * An MR creation: one job per BRANCH target (`_` = the flow-level MR) — a
 * flow-level key would collapse separate named branch-fact creations, so
 * the key carries the branch. Freed by `JobQueue.complete` in the same
 * statement that lands the job done (a re-approve after a failed creation
 * must be able to enqueue a fresh intent; the adopt path dedups the side
 * effect, not the key).
 */
export const mrCreateDedupKey = (flowId: string, branch?: string): string => `mr_create:${flowId}:${branch ?? '_'}`;

/**
 * A post-terminal follow-on (T06): one live advance intent per (flow, node,
 * mode) — the modes are distinct follow-ons (the full post-terminal
 * dispatch, the plain edge walk, the after-approval dispatch), so they
 * dedup independently. Freed by `JobQueue.complete` when the follow-on
 * lands, so a loop re-entry enqueues a fresh intent.
 */
export const edgeAdvanceDedupKey = (flowId: string, nodeKey: string, mode: string): string =>
  `edge_advance:${flowId}:${nodeKey}:${mode}`;

/**
 * A flow start (T06): one live start intent per flow, freed when the start
 * walk lands — a manual re-start after completion enqueues a fresh intent
 * (the walk itself re-skips non-pending nodes, so a replay is a no-op).
 */
export const flowStartDedupKey = (flowId: string): string => `flow_start:${flowId}`;
