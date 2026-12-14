import { NextResponse } from 'next/server';
import { writerLockTracker } from '@/lib/composition/processServices';
import { db } from '@/lib/db/app';
import { writerLockHeld } from '@/lib/engine/runtime/locks/utils/writerLockStatus';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Liveness + writer-lock probe (engine overhaul step 03): `writer` is shared
 * truth read from `pg_locks` — true when the worker process holds the
 * Postgres advisory lock that gates the poller, reconciler and job sweeps.
 * `since` is when THIS process first observed the lock held (pg_locks does
 * not record acquisition time; treat it as best-effort, not exact). The
 * first-seen stamp lives in the process-services container
 * (`writerLockTracker`), not route module state, so HMR / per-module-graph
 * copies cannot reset or disagree on it.
 */
export async function GET() {
  const writer = await writerLockHeld(db.prisma);
  if (writer && writerLockTracker.firstSeenHeld === null) writerLockTracker.firstSeenHeld = Date.now();
  if (!writer) writerLockTracker.firstSeenHeld = null;
  return NextResponse.json({
    ok: true,
    writer,
    since:
      writer && writerLockTracker.firstSeenHeld !== null
        ? new Date(writerLockTracker.firstSeenHeld).toISOString()
        : null,
  });
}
