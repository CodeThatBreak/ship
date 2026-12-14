import 'server-only';

import { Prisma } from '@prisma/client';
import { db } from '../../../../../db/app';
import type { QueryExecutor } from '../../../../../db/database';
import { RUN_AGENT_REF, RUN_STATUS } from '../../../../constants/vocabulary';
import { RUN_LEASE_SECONDS } from '../../../../constants/leases';
import { RunSupersededError } from '../../../../errors/runSupersededError';

/** Prisma unique-violation error code: a concurrent writer created the row
 *  first (the `runs_run_ref_key` unique index, T25) — refetch, don't fail. */
const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * Run-row bookkeeping for node support: the placeholder-run claim, the
 * agent-ref upgrade CAS and the latest-agent lookup, over Prisma. `NodeSupport`
 * delegates to these; every multi-statement sequence is one transaction
 * (step 06, Invariant 7).
 */

/** The NodeSupport transaction seam (opens a tx, or joins the caller's). */
type TransactionFn = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>, tx?: Prisma.TransactionClient) => Promise<T>;

/**
 * Placeholder run row for the current attempt — written at the start of
 * `executeRun` so reconcile sees a run while the agent is still starting.
 * `run_ref` is the attempt token until `persistRun` upgrades the row; the
 * attempt token, capability token and a run lease are stamped next to it.
 */
export const registerStartupRunRows = async (
  transaction: TransactionFn,
  flowId: string,
  nodeId: string,
  attemptId: string,
  apiToken?: string | null
): Promise<void> => {
  const leaseUntil = new Date(Date.now() + RUN_LEASE_SECONDS * 1000);
  try {
    // Supersede check + placeholder lookup + close-prior + insert in ONE tx
    // (step 06, Invariant 7; T25: `runs.run_ref` is unique, so the placeholder
    // is found/reclaimed by identity inside the tx, and a concurrent
    // registration loses on the unique index — caught below, refetched).
    await transaction(async t => {
      // T05: a superseded attempt registering late must never close its
      // successor's placeholder — the node's current token decides. (Closing
      // PRIOR attempts' stale rows when the CURRENT attempt registers is the
      // intended cleanup below.)
      const current = await t.node.findUnique({
        where: { id: nodeId },
        select: { attemptId: true, status: true },
      });
      if (current && current.attemptId !== attemptId) {
        throw new RunSupersededError(nodeId, current.status, attemptId);
      }
      const byRef = await t.run.findUnique({
        where: { runRef: attemptId },
        select: { id: true, nodeId: true, agentRef: true, status: true },
      });
      if (byRef?.nodeId === nodeId && byRef.status === RUN_STATUS.RUNNING && byRef.agentRef === RUN_AGENT_REF.PENDING) {
        return; // idempotent re-register of the live placeholder
      }
      await t.run.updateMany({
        where: { nodeId, status: RUN_STATUS.RUNNING, ...(byRef?.nodeId === nodeId ? { id: { not: byRef.id } } : {}) },
        data: { status: RUN_STATUS.ERROR, leaseUntil: null, updatedAt: new Date() },
      });
      if (byRef?.nodeId === nodeId) {
        // A closed placeholder for this attempt still holds the run_ref —
        // reclaim it in place instead of inserting a duplicate identity.
        await t.run.update({
          where: { id: byRef.id },
          data: {
            status: RUN_STATUS.RUNNING,
            agentRef: RUN_AGENT_REF.PENDING,
            attemptId,
            apiToken: apiToken ?? null,
            leaseUntil,
            updatedAt: new Date(),
          },
        });
        return;
      }
      // api_token (step 08): the claim-minted capability token rides the startup row.
      await t.run.create({
        data: {
          id: db.uid('run_'),
          flowId,
          nodeId,
          agentRef: RUN_AGENT_REF.PENDING,
          runRef: attemptId,
          attemptId,
          apiToken: apiToken ?? null,
          // Claim insert: the lease timestamp is computed in JS instead of the
          // old `now() + make_interval(...)` SQL — the single-writer lock makes
          // app-clock skew acceptable (decision in orm-migration task 03).
          leaseUntil,
          status: RUN_STATUS.RUNNING,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      });
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // A concurrent registration created this attempt's placeholder first and
    // committed while this tx waited on the unique index — that row IS the
    // placeholder this call asked for.
    const winner = await db.prisma.run.findUnique({
      where: { runRef: attemptId },
      select: { nodeId: true, agentRef: true, status: true },
    });
    if (winner?.nodeId === nodeId && winner.status === RUN_STATUS.RUNNING && winner.agentRef === RUN_AGENT_REF.PENDING) {
      return;
    }
    throw error;
  }
};

/**
 * Upgrade the placeholder run row to the real agent run — or, when the
 * placeholder is gone, close stale rows and insert a fresh one. Returns the
 * surviving run row's id.
 */
export const persistRunRows = async (
  transaction: TransactionFn,
  flowId: string,
  nodeId: string,
  agentId: string,
  runId: string,
  apiToken?: string | null,
  /** The run's held attempt token (T05), captured at executeRun start.
   *  Omitted: resolved from the node row (legacy callers/tests with no
   *  supersede window). */
  heldAttemptId?: string | null
): Promise<string> => {
  const leaseUntil = new Date(Date.now() + RUN_LEASE_SECONDS * 1000);
  try {
    // The whole upgrade sequence — attempt fence, placeholder CAS, sibling
    // close, fallback insert — is ONE transaction (T25): `runs.run_ref` is
    // unique, so a concurrent persist of the same run loses on the index
    // (caught below, refetched) instead of leaving two `running` rows.
    return await transaction(async t => {
      const node = await t.node.findUnique({
        where: { id: nodeId },
        select: { attemptId: true, status: true },
      });
      const attemptId = heldAttemptId ?? node?.attemptId ?? null;
      if (attemptId) {
        // T05: the held token no longer matches the node ⇒ this run was
        // superseded. Close NOTHING (the successor's rows are live) and say so.
        if (node?.attemptId !== attemptId) {
          throw new RunSupersededError(nodeId, node?.status ?? 'unknown', attemptId);
        }
        const changes = await t.run.updateMany({
          where: {
            nodeId,
            status: RUN_STATUS.RUNNING,
            agentRef: RUN_AGENT_REF.PENDING,
            runRef: attemptId,
          },
          data: {
            agentRef: agentId,
            runRef: runId,
            attemptId,
            // Lease re-stamp rides the upgrade CAS: computed in JS (single-writer
            // lock makes app-clock skew acceptable — same rationale as the claim
            // inserts) so the fenced upgrade stays ONE statement.
            leaseUntil,
            updatedAt: new Date(),
          },
        });
        if (changes.count === 1) {
          const upgraded = await t.run.findUnique({ where: { runRef: runId }, select: { id: true } });
          if (upgraded) {
            // close only THIS attempt's other rows — never a successor's (T05)
            await t.run.updateMany({
              where: { nodeId, status: RUN_STATUS.RUNNING, runRef: { not: runId }, attemptId },
              data: { status: RUN_STATUS.ERROR, updatedAt: new Date() },
            });
            return upgraded.id;
          }
        }
      }
      // Placeholder gone but the attempt is still current (or no attempt is
      // held at all — converse/test rows). A row already carrying this runId
      // is this run's row (concurrent persist won, or an idempotent
      // re-persist): return it, closing this attempt's OTHER running rows.
      const existing = await t.run.findUnique({
        where: { runRef: runId },
        select: { id: true, nodeId: true },
      });
      if (existing?.nodeId === nodeId) {
        await t.run.updateMany({
          where: { nodeId, status: RUN_STATUS.RUNNING, runRef: { not: runId }, ...(attemptId ? { attemptId } : {}) },
          data: { status: RUN_STATUS.ERROR, updatedAt: new Date() },
        });
        return existing.id;
      }
      // Close out prior `running` rows FOR THIS ATTEMPT ONLY (T05 — the
      // unscoped close could kill a successor's live row) and insert fresh.
      // With no attempt held there is no successor to protect and the legacy
      // close-all stands.
      await t.run.updateMany({
        where: { nodeId, status: RUN_STATUS.RUNNING, ...(attemptId ? { attemptId } : {}) },
        data: { status: RUN_STATUS.ERROR, updatedAt: new Date() },
      });
      const id = db.uid('run_');
      await t.run.create({
        data: {
          id,
          flowId,
          nodeId,
          agentRef: agentId,
          runRef: runId,
          attemptId: attemptId ?? null,
          apiToken: apiToken ?? null,
          // Claim insert: lease computed in JS (see registerStartupRun).
          leaseUntil,
          status: RUN_STATUS.RUNNING,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      });
      return id;
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // A concurrent persist created this run's row first and committed while
    // this tx waited on the unique index — that row is this run's row.
    const winner = await db.prisma.run.findUnique({
      where: { runRef: runId },
      select: { id: true, nodeId: true },
    });
    if (winner?.nodeId === nodeId) {
      return winner.id;
    }
    throw error;
  }
};

/** The most recent real (non-placeholder) agent ref for a node's runs. */
export const lastRunAgentId = async (nodeId: string, tx?: QueryExecutor): Promise<string | null> => {
  const row = await (tx ?? db.prisma).run.findFirst({
    where: { nodeId, agentRef: { not: RUN_AGENT_REF.PENDING } },
    orderBy: { createdAt: 'desc' },
    select: { agentRef: true },
  });
  return row?.agentRef ?? null;
};

/** Update the run row with the real agent/session id once known (local mode). */
export const setRunAgentIdRow = async (runId: string, agentId: string): Promise<void> => {
  await db.prisma.run.updateMany({
    where: { runRef: runId },
    data: { agentRef: agentId, updatedAt: new Date() },
  });
};
