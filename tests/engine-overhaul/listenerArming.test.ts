/**
 * The standing listener — flow-start arming and the sweep gate
 * (resolve-external-branch.md Phase 2, listener rows B1–B4/B11 + B3):
 * an entry-position debounced-comments node (no incoming `next` edges) arms
 * its quiet window at flow start — a resolve-only custom template listens
 * without any upstream — and the current sweep behavior pins around it:
 * zero comments defer (B2), comment → bounce → quiet+idle fires (B4), a
 * busy gateless chain defers (B11), and an unattached flow is never polled
 * for comments (B3 — ingestion is MR-scoped).
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import type { HostComment } from '@/lib/engine/ports/gitHost';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');
const { FlowHarness, until } = await import('../helpers/flowHarness');

const harness = new FlowHarness({ db, flowEngine, templateStore });

beforeAll(resetTestDatabase);

/** A resolve-only (gateless) inline flow — the standing-listener template. */
const resolveOnlyFlow = (minutes: number): Promise<string> =>
  harness.seedInlineFlow(
    [{ key: 'resolve', def: 'nt_resolve', trigger: { type: 'debounced', minutes, wait_for: 'comments' } }],
    []
  );

const readNode = async (flowId: string, nodeKey: string): Promise<{ status: string; waitUntil: Date | null }> => {
  const row = (
    await db.prisma.$queryRawUnsafe<{ status: string; waitUntil: Date | null }[]>(
      `SELECT status, wait_until AS "waitUntil" FROM nodes WHERE flow_id=$1 AND node_key=$2`,
      flowId,
      nodeKey
    )
  )[0];
  if (!row) throw new Error(`test: no node row for ${flowId}/${nodeKey}`);
  return row;
};

const hostComment = (id: string): HostComment => ({
  id,
  threadId: `thread_${id}`,
  body: 'please fix the failing check',
  author: 'reviewer',
  resolvable: true,
  resolved: false,
  system: false,
  createdAt: new Date().toISOString(),
});

describe('the standing listener arms at flow start (B1) and sweeps (B2/B4/B11)', () => {
  it('B1: a resolve-only flow created with autoStart holds waiting with a stamped window', async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: 'resolve', def: 'nt_resolve', trigger: { type: 'debounced', minutes: 10, wait_for: 'comments' } }],
      [],
      { autoStart: true }
    );

    await until(async () => (await readNode(flowId, 'resolve')).status === 'waiting', 'the resolve listener to arm');

    const row = await readNode(flowId, 'resolve');
    expect(row.status).toBe('waiting');
    if (!row.waitUntil) throw new Error('expected the armed listener to carry a wait_until deadline');
    expect(row.waitUntil.getTime()).toBeGreaterThan(Date.now());
    // the listener only holds the quiet window — no run started
    expect(flowEngine.transitions.records(flowId).filter(r => r.key === 'resumeWait')).toHaveLength(0);
  }, 15_000);

  it('B2: armed with zero open comments — every sweep defers, it never fires', async () => {
    const flowId = await resolveOnlyFlow(5);
    const waits = flowEngine.waitsStore;
    await waits.armEntryCommentWaits(flowId);
    await db.prisma.$executeRawUnsafe(
      `UPDATE nodes SET wait_until = now() - interval '1 minute' WHERE flow_id=$1 AND node_key='resolve'`,
      flowId
    );

    await waits.sweepDueWaits(flowId);

    const row = await readNode(flowId, 'resolve');
    expect(row.status).toBe('waiting');
    if (!row.waitUntil) throw new Error('expected the deferred listener to re-stamp its window');
    expect(row.waitUntil.getTime()).toBeGreaterThan(Date.now());
    expect(flowEngine.transitions.records(flowId).filter(r => r.key === 'resumeWait')).toHaveLength(0);
  });

  it('B4: comment → bounce → quiet+idle sweep fires the resolve run', async () => {
    const flowId = await resolveOnlyFlow(0);
    const waits = flowEngine.waitsStore;
    await waits.armEntryCommentWaits(flowId);
    await flowEngine.ingest.ingestComments(flowId, [hostComment('gl_b4')]);
    await waits.bounceCommentWaits(flowId);

    const runNode = vi.spyOn(flowEngine, 'runNode').mockResolvedValue('run_1');
    vi.spyOn(flowEngine, 'postTerminal').mockResolvedValue(undefined);

    await waits.sweepDueWaits(flowId);

    await until(async () => runNode.mock.calls.length > 0, 'the fired wait to start the resolve run');
    const [calledFlowId, nodeKey] = runNode.mock.calls[0] ?? [];
    expect(calledFlowId).toBe(flowId);
    expect(nodeKey).toBe('resolve');
    expect(await harness.nodeStatus(flowId, 'resolve')).toBe('running');
  });

  it('B11: a busy gateless chain defers the sweep fire', async () => {
    // the plan sibling is manual: the fixture parks it `running` to make the
    // chain busy — an auto entry plan would have started the walk at
    // creation (J1) and raced this fixture (its own run could fail before
    // the sweep, un-busying the chain)
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
        { key: 'resolve', def: 'nt_resolve', trigger: { type: 'debounced', minutes: 5, wait_for: 'comments' } },
      ],
      []
    );
    const waits = flowEngine.waitsStore;
    await waits.armEntryCommentWaits(flowId);
    await flowEngine.ingest.ingestComments(flowId, [hostComment('gl_b11')]);
    // gateless template → the whole graph is the chain (chainNodeKeys); a
    // running sibling node defers the fire even with an open comment
    await harness.setNodeForFixture(flowId, 'plan', 'running');
    await db.prisma.$executeRawUnsafe(
      `UPDATE nodes SET wait_until = now() - interval '1 minute' WHERE flow_id=$1 AND node_key='resolve'`,
      flowId
    );

    await waits.sweepDueWaits(flowId);

    const row = await readNode(flowId, 'resolve');
    expect(row.status).toBe('waiting');
    if (!row.waitUntil) throw new Error('expected the deferred listener to re-stamp its window');
    expect(row.waitUntil.getTime()).toBeGreaterThan(Date.now());
    expect(flowEngine.transitions.records(flowId).filter(r => r.key === 'resumeWait')).toHaveLength(0);
  });
});

describe('cold flow invisibility (B3)', () => {
  it('B3: an unattached flow is not polled for comments — no ingest, no bounce', async () => {
    const flowId = await resolveOnlyFlow(5);
    await flowEngine.waitsStore.armEntryCommentWaits(flowId);
    const armed = await readNode(flowId, 'resolve');

    // a comment webhook for an MR nothing in the database is attached to
    await flowEngine.handleHostEvent({
      kind: 'cr_comment',
      projectId: 424242,
      projectUrl: 'https://git.example.com/unattached/repo.git',
      crNumber: 99,
      comment: hostComment('gl_b3'),
    });

    expect(await db.prisma.comment.count({ where: { flowId } })).toBe(0);
    const after = await readNode(flowId, 'resolve');
    expect(after.status).toBe('waiting');
    expect(after.waitUntil?.getTime()).toBe(armed.waitUntil?.getTime());
    const events = await harness.events(flowId, { type: 'lifecycle' });
    expect(events.filter(e => e.message.includes('resolve queued'))).toHaveLength(0);
  });
});
