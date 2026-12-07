/**
 * The standing listener — the re-arm after a cycle (resolve-external-branch.md
 * Phase 2, listener rows B5–B10 + E-R3): the resolve `loopReentry` effect runs
 * `advanceFrom` FIRST, then `rearmAfterCycle` — a loop-fired cycle reset the
 * node to `pending` (LoopJoin owns it — B6 skip), while a falsy loop (B7) or a
 * gateless graph (B5) left it `done` and the listener re-arms through the
 * declared `rearmWait` transition. A failed resolve holds for manual retry
 * (B8), manual claims already work from `waiting` (B9), and the seeded SDLC
 * template's resolve is never entry-position, so flow start does not arm it
 * (B10 regression pin). E-R3: the re-arm keeps a gateless flow `active`.
 *
 * Terminal states are placed via fixture writes and asserted through the
 * engine's own transitions (the loopReentryReset precedent).
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');
const { FlowHarness, until } = await import('../helpers/flowHarness');
const { importTemplateYaml } = await import('@/lib/engine/templates/templateYaml');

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

const flowStatus = async (flowId: string): Promise<string> => {
  const row = (
    await db.prisma.$queryRawUnsafe<{ status: string }[]>(`SELECT status FROM flows WHERE id=$1`, flowId)
  )[0];
  if (!row) throw new Error(`test: no flow row for ${flowId}`);
  return row.status;
};

/** The BgRunner heartbeat (`touch` in its finally) — proof the bg walk settled. */
const flowUpdatedAt = async (flowId: string): Promise<Date | null> => {
  const row = (
    await db.prisma.$queryRawUnsafe<{ updatedAt: Date }[]>(
      `SELECT updated_at AS "updatedAt" FROM flows WHERE id=$1`,
      flowId
    )
  )[0];
  return row?.updatedAt ?? null;
};

/**
 * SDLC-shaped listener loop: resolve → (loop, pushed) → gate → verify →
 * resolve. The gate holds a timer wait so its stage never completes
 * synchronously (the pipeline gate runs its own wait loop in the real
 * template) — the LoopJoin reset stays visible when the registration's
 * re-arm step runs.
 */
const loopYaml = `
name: Listener loop
trigger:
  type: manual
nodes:
  - key: resolve
    type: builtin/resolve
    trigger:
      type: debounced
      minutes: 10
      wait_for: comments
  - key: gate
    type: script
    trigger:
      type: auto
      wait_for: timer
      minutes: 5
    config:
      runtime: shell
      script: "echo '{}'"
  - key: verify
    type: script
    trigger:
      type: auto
    config:
      runtime: shell
      script: "echo '{}'"
edges:
  - [resolve, gate, {kind: loop, condition: "nodes.resolve.output.pushed = true"}]
  - [gate, verify]
  - [verify, resolve]
`;

const loopFlow = async (namePrefix: string): Promise<string> => {
  const { id: templateId } = await importTemplateYaml(templateStore, loopYaml, { namePrefix });
  return harness.seedFlowFromTemplate(templateId);
};

describe('the listener re-arms after a cycle (B5/B7/B8) and skips when the loop owns it (B6)', () => {
  it('B5/E-R3: a gateless done resolve re-arms and the flow stays active', async () => {
    const flowId = await resolveOnlyFlow(10);
    await harness.setNodeOutputForFixture(flowId, 'resolve', 'done', { pushed: false });

    await flowEngine.postTerminal(flowId, 'resolve');

    const row = await readNode(flowId, 'resolve');
    expect(row.status).toBe('waiting');
    if (!row.waitUntil) throw new Error('expected the re-armed listener to carry a fresh window');
    expect(row.waitUntil.getTime()).toBeGreaterThan(Date.now());
    // the re-arm went through the declared transition, not a raw write
    expect(flowEngine.transitions.records(flowId).some(r => r.key === 'rearmWait')).toBe(true);
    // E-R3: nothing auto-completes a listener flow — it stays active and polled
    expect(await flowStatus(flowId)).toBe('active');
    const events = await harness.events(flowId, { type: 'lifecycle' });
    expect(events.some(e => e.message.includes('re-armed for new comments'))).toBe(true);
  });

  it('B6: a truthy loop resets the resolve to pending — the re-arm skips', async () => {
    const flowId = await loopFlow('ovh-listener-loop');
    // end of a pushed cycle: gate/review finished, resolve done with pushed=true
    await harness.setNodeOutputForFixture(flowId, 'gate', 'done', {});
    await harness.setNodeOutputForFixture(flowId, 'verify', 'done', {});
    await harness.setNodeOutputForFixture(flowId, 'resolve', 'done', { pushed: true });

    await flowEngine.postTerminal(flowId, 'resolve');

    // LoopJoin reset the resolve downstream of the loop target — pending, no deadline
    const row = await readNode(flowId, 'resolve');
    expect(row.status).toBe('pending');
    expect(row.waitUntil).toBeNull();
    expect(flowEngine.transitions.records(flowId).some(r => r.key === 'loopReentry' && r.nodeKey === 'resolve')).toBe(
      true
    );
    expect(flowEngine.transitions.records(flowId).some(r => r.key === 'rearmWait')).toBe(false);
    // the loop took over: the gate re-armed its timer wait for the next cycle
    expect(await harness.nodeStatus(flowId, 'gate')).toBe('waiting');
  });

  it('B7: a falsy loop (answered-only cycle) leaves the node done — it re-arms', async () => {
    const flowId = await loopFlow('ovh-listener-answered');
    await harness.setNodeOutputForFixture(flowId, 'resolve', 'done', { pushed: false });

    await flowEngine.postTerminal(flowId, 'resolve');

    // the loop edge stayed inactive and the resolve held done — the listener
    // keeps the chain listening after non-pushed cycles (the deliberate
    // behavior change over the previous permanently-deaf posture)
    const row = await readNode(flowId, 'resolve');
    expect(row.status).toBe('waiting');
    if (!row.waitUntil) throw new Error('expected the re-armed listener to carry a fresh window');
    expect(row.waitUntil.getTime()).toBeGreaterThan(Date.now());
    expect(flowEngine.transitions.records(flowId).some(r => r.key === 'loopReentry' && r.nodeKey === 'resolve')).toBe(
      false
    );
    expect(flowEngine.transitions.records(flowId).some(r => r.key === 'rearmWait')).toBe(true);
    // J1: the gate is an entry-position auto timer-wait node — the walk armed
    // its wait at flow creation (B6's `waiting` comes from the loop reset,
    // this one from creation; the transitions records above tell them apart)
    expect(await harness.nodeStatus(flowId, 'gate')).toBe('waiting');
  });

  it('B8: a failed resolve never re-arms — it holds for manual retry', async () => {
    const flowId = await resolveOnlyFlow(10);
    await harness.setNodeForFixture(flowId, 'resolve', 'failed');

    await flowEngine.postTerminal(flowId, 'resolve');

    const row = await readNode(flowId, 'resolve');
    expect(row.status).toBe('failed');
    expect(row.waitUntil).toBeNull();
    expect(flowEngine.transitions.records(flowId).some(r => r.key === 'rearmWait')).toBe(false);
  });
});

describe('manual claims and the SDLC regression pin (B9/B10)', () => {
  it('B9: a manual resolve claim works from waiting', async () => {
    const flowId = await resolveOnlyFlow(10);
    await flowEngine.waitsStore.armEntryCommentWaits(flowId);
    expect(await harness.nodeStatus(flowId, 'resolve')).toBe('waiting');

    await harness.claimNode(flowId, 'resolve', 'manualResolve');

    expect(await harness.nodeStatus(flowId, 'resolve')).toBe('running');
  });

  it('B10: the seeded SDLC template never arms resolve at flow start', async () => {
    const flowId = await harness.seedSdlcFlow();
    const before = await flowUpdatedAt(flowId);

    await flowEngine.start(flowId);
    await until(async () => {
      const at = await flowUpdatedAt(flowId);
      return before != null && at != null && at.getTime() > before.getTime();
    }, 'the flow-start walk to settle');

    // resolve is not entry-position (incoming review → resolve edge) — the
    // review → resolve chain arm path owns it, so sequencing is unchanged
    const row = await readNode(flowId, 'resolve');
    expect(row.status).toBe('pending');
    expect(row.waitUntil).toBeNull();
    expect(await harness.nodeStatus(flowId, 'review')).toBe('pending');
    expect(flowEngine.transitions.records(flowId).some(r => r.key === 'rearmWait')).toBe(false);
    const events = await harness.events(flowId, { nodeKey: 'resolve' });
    expect(events).toHaveLength(0);
  }, 15_000);
});
