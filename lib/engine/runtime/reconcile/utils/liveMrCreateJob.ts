import 'server-only';

import { db } from '../../../../db/app';
import { JOB_KIND } from '../../jobs/constants/jobVocabulary';

/**
 * Whether a live `mr_create` job exists for the flow: queued, or claimed with
 * an unexpired lease (a claimed job whose lease lapsed is the sweep's to
 * re-claim). The reconcile matrix's journal guard — while a live intent owns
 * the flow's MR creation, the journal (its re-claim's adopt path), not a
 * revert, finishes an interrupted creation.
 *
 * Contained raw (target-architecture §8, Invariant 7 — the jobs clock rule):
 * lease liveness compares against DB-server time (`lease_until > now()`),
 * which Prisma's query API cannot express.
 */
export const hasLiveMrCreateJob = async (flowId: string): Promise<boolean> =>
  Boolean(
    (
      await db.prisma.$queryRawUnsafe<{ ok: number }[]>(
        `SELECT 1 AS ok FROM jobs WHERE flow_id=$1 AND kind=$2
       AND (status='queued' OR (status='claimed' AND lease_until > now()))
     LIMIT 1`,
        flowId,
        JOB_KIND.MR_CREATE
      )
    )[0]
  );
