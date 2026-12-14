import { testAll, testGet, testRun } from '@/tests/helpers/rawTestDb';
import { assignTestDatabase } from '@/tests/helpers/testDatabase';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

assignTestDatabase();

process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-loop-cap-')), 'test.db');

const { FlowEngine } = await import('./flowEngine/flowEngine');
const { importTemplateYaml } = await import('./templates/templateYaml');
const { templateStore } = await import('./templates/templateStore');
const { LOOP_LIMITS } = await import('./runtime/staging/constants/loopCap');
const { EVENT_KIND, ARTIFACT_KIND } = await import('./constants/vocabulary');

// a two-node cycle whose loop edge condition is always true (self-edges are
// lint-rejected). Manual triggers keep StageRunner from executing the nodes
// after the LoopJoin reset, so a granted re-entry reads deterministically as
// "reset to pending" (the loopReset harness pattern).
const cycleYaml = `
name: Always-true loop cycle
trigger:
  type: manual
nodes:
  - key: a
    type: script
    trigger:
      type: manual
    config:
      runtime: shell
      script: "true"
  - key: b
    type: script
    trigger:
      type: manual
    config:
      runtime: shell
      script: "true"
edges:
  - [a, b]
  - [b, a, {kind: loop, condition: "true"}]
`;

const now = () => new Date().toISOString();

const setNode = (flowId: string, nodeKey: string, status: string) =>
  testRun(`UPDATE nodes SET status=$1, updated_at=$2 WHERE flow_id=$3 AND node_key=$4`, status, now(), flowId, nodeKey);

const statusOf = async (flowId: string, nodeKey: string): Promise<string> =>
  (await testGet<{ status: string }>(`SELECT status FROM nodes WHERE flow_id=$1 AND node_key=$2`, flowId, nodeKey))
    ?.status ?? '';

/** Stamp a per-edge cap override onto the flow's graph snapshot (the runtime graph of record). */
const stampCap = async (flowId: string, cap: number): Promise<void> => {
  const row = await testGet<{ template_graph: unknown }>(
    `SELECT template_graph FROM flows WHERE id=$1`,
    flowId
  );
  if (!row) throw new Error(`flow ${flowId} has no graph snapshot to stamp`);
  const graph = row.template_graph as { edges: Array<{ maxIterations?: number | null }> };
  for (const e of graph.edges) e.maxIterations = cap;
  await testRun(`UPDATE flows SET template_graph=$1 WHERE id=$2`, JSON.stringify(graph), flowId);
};

type LedgerRow = { meta: unknown };

const ledgerOf = async (flowId: string): Promise<{ iteration: number; cap: number; exceeded: boolean }> => {
  const row = await testGet<LedgerRow>(
    `SELECT meta FROM artifacts WHERE flow_id=$1 AND kind=$2 ORDER BY version DESC LIMIT 1`,
    flowId,
    ARTIFACT_KIND.LOOP_ITERATIONS
  );
  if (!row) throw new Error(`flow ${flowId} has no loop-iteration ledger`);
  const meta = typeof row.meta === 'string' ? JSON.parse(row.meta) : row.meta;
  const edges = (meta as { edges: Array<{ iteration: number; cap: number; exceeded: boolean }> }).edges;
  const entry = edges[0];
  if (!entry) throw new Error(`flow ${flowId} ledger has no entries`);
  return { iteration: entry.iteration, cap: entry.cap, exceeded: entry.exceeded };
};

const capEventCount = async (flowId: string): Promise<number> => {
  const rows = await testAll<{ n: bigint }>(
    `SELECT COUNT(*) AS n FROM events WHERE flow_id=$1 AND type=$2`,
    flowId,
    EVENT_KIND.LOOP_CAP_EXCEEDED
  );
  return Number(rows[0]?.n ?? 0);
};

const makeFlow = async (tag: string, cap: number | null): Promise<string> => {
  const { id: templateId } = await importTemplateYaml(templateStore, cycleYaml, {
    namePrefix: `loop-cap-${tag}`,
  });
  const taskId = `task_loop_cap_${tag}`;
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    taskId,
    'jira',
    `LOOPCAP-${tag}`,
    'loop cap test',
    'open',
    'task',
    'P2'
  );
  const flowId = await new FlowEngine().create(taskId, 'https://example.com/repo.git', 'loop cap test', {
    templateId,
    autoStart: false,
  });
  if (cap != null) await stampCap(flowId, cap);
  return flowId;
};

/** Seed one completed cycle (both nodes done), then advance from the loop source. */
const seedDoneCycle = async (flowId: string): Promise<void> => {
  await setNode(flowId, 'a', 'done');
  await setNode(flowId, 'b', 'done');
};

describe('loop iteration cap (T08)', () => {
  // iterations are driven the loopReset way: seed a completed cycle, then one
  // advance — a granted re-entry shows as the LoopJoin reset (target back to
  // pending); the cap-exceeding advance leaves the target untouched, fails
  // the source and emits the typed event.
  it('always-true loop stops at the configured cap, failing the source with a typed event', async () => {
    const flowId = await makeFlow('cfg2', 2);
    const engine = new FlowEngine();

    for (let i = 0; i < 2; i++) {
      await seedDoneCycle(flowId);
      await engine.advanceFrom(flowId, 'b');
      expect(await statusOf(flowId, 'a')).toBe('pending');
      expect(await statusOf(flowId, 'b')).toBe('pending');
    }

    await seedDoneCycle(flowId);
    await engine.advanceFrom(flowId, 'b');

    expect(await statusOf(flowId, 'b')).toBe('failed');
    expect(await statusOf(flowId, 'a')).toBe('done');
    expect(await ledgerOf(flowId)).toEqual({ iteration: 2, cap: 2, exceeded: true });
    expect(await capEventCount(flowId)).toBe(1);

    // the read model exposes the spent budget
    const snapshot = await engine.get(flowId);
    expect(snapshot?.loopIterations).toEqual([
      { from: 'b', to: 'a', nodeKey: 'a', iteration: 2, cap: 2, exceeded: true },
    ]);
  });

  it('counter survives engine reconstruction: a fresh engine respects the latched budget without re-emitting', async () => {
    const flowId = await makeFlow('restart1', 1);
    await seedDoneCycle(flowId);
    await new FlowEngine().advanceFrom(flowId, 'b');
    expect(await statusOf(flowId, 'a')).toBe('pending');

    await seedDoneCycle(flowId);
    await new FlowEngine().advanceFrom(flowId, 'b');
    expect(await statusOf(flowId, 'b')).toBe('failed');
    expect(await statusOf(flowId, 'a')).toBe('done');
    expect(await capEventCount(flowId)).toBe(1);

    // simulated restart: a brand-new engine over the same persisted state.
    // The budget is latched in the ledger — no reset, no second event.
    await new FlowEngine().advanceFrom(flowId, 'b');
    expect(await statusOf(flowId, 'a')).toBe('done');
    expect(await capEventCount(flowId)).toBe(1);
    expect(await ledgerOf(flowId)).toEqual({ iteration: 1, cap: 1, exceeded: true });

    // even with the source back at a success terminal, the latch holds: the
    // budget fails it again deterministically, still without a duplicate event
    await setNode(flowId, 'b', 'done');
    await new FlowEngine().advanceFrom(flowId, 'b');
    expect(await statusOf(flowId, 'b')).toBe('failed');
    expect(await statusOf(flowId, 'a')).toBe('done');
    expect(await capEventCount(flowId)).toBe(1);
  });

  it('defaults to the LOOP_LIMITS cap when the edge carries no override', async () => {
    const flowId = await makeFlow('default', null);
    const engine = new FlowEngine();

    for (let i = 0; i < LOOP_LIMITS.MAX_ITERATIONS; i++) {
      await seedDoneCycle(flowId);
      await engine.advanceFrom(flowId, 'b');
      expect(await statusOf(flowId, 'a')).toBe('pending');
    }

    await seedDoneCycle(flowId);
    await engine.advanceFrom(flowId, 'b');

    expect(await statusOf(flowId, 'b')).toBe('failed');
    expect(await statusOf(flowId, 'a')).toBe('done');
    expect(await ledgerOf(flowId)).toEqual({
      iteration: LOOP_LIMITS.MAX_ITERATIONS,
      cap: LOOP_LIMITS.MAX_ITERATIONS,
      exceeded: true,
    });
    expect(await capEventCount(flowId)).toBe(1);
  });
});
