/**
 * The generic approval gate (node-trigger-approval-split plan §3): ONE central
 * policy (`NodeApprovalPolicy` → `GraphNodeApprovalPolicy`) decides whether a
 * node's successful outcome finishes `done` or holds at `awaiting_approval` —
 * the same rule for every kind. Parameterized across Agent, HTTP, Script,
 * Decision, and the Start entry; the declarative kinds ride the same
 * `NodeDefinition.applyOutcome` door.
 *
 * Pinned invariant (plan §3.1): a node held at `awaiting_approval` is NOT a
 * terminal success — `postTerminal` neither dispatches `afterSuccess` effects
 * nor advances the edges (otherwise every approval hold would silently
 * advance). `awaiting_approval` must never join
 * `NODE_TERMINAL_SUCCESS_STATUSES`.
 *
 * Run attribution (plan §3.2): approving attributes the follow-on run to the
 * first downstream node the engine will actually start (auto, or a
 * debounced-comments listener — the `entryPositionStart` predicate), never to
 * the approving node. The selection predicate is pinned at the service level
 * (`flowApprovalService.test.ts`); the engine-level test here pins the
 * behavioral consequence (the listener arms on approval).
 *
 * HTTP and Script probes finish through the shared `applyOutcome` +
 * `postTerminal` seam (their runs do host I/O — the network/OS surface is not
 * this test's subject); Agent, Decision, and Start run full-engine through
 * the fake agent port.
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, test } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';
import { FlowHarness, until } from '../helpers/flowHarness';
import { registerFakeAgentPort } from '../helpers/fakeAgentPort';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');

const agent = registerFakeAgentPort(v => db.setSetting('default_harness', v));
const harness = new FlowHarness({ db, flowEngine, templateStore });
// `cwd: repo` script probes need a registered repo with a local checkout dir
await harness.registerRepoWithLocalPath(fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-ovh-approval-repo-')));

beforeAll(resetTestDatabase);

// ── probe fixtures per kind ──────────────────────────────────────────────────

type ProbeKind = 'agent' | 'http' | 'script' | 'decision' | 'start';

interface ProbeSpec {
  def: string;
  config: Record<string, unknown>;
  /** the probe's valid success output (the def's output contract) */
  output: Record<string, unknown>;
  /** whether the probe runs full-engine through the fake agent port (auto
   *  trigger + upstream manual prep; the other kinds drive the shared
   *  applyOutcome + postTerminal seam directly) */
  fullRun: boolean;
}

const PROBES: Record<ProbeKind, ProbeSpec> = {
  agent: {
    def: 'nt_st_summarize',
    config: { mode: 'plan', output: 'markdown', prompt: 'write the docs' },
    output: { markdown: 'hello' },
    fullRun: true,
  },
  http: {
    def: 'nt_st_notify',
    config: { url: 'https://hooks.example.invalid/none', method: 'GET', body: '' },
    output: { status: 200, ok: true, body: 'ok', headers: {} },
    fullRun: false,
  },
  script: {
    def: 'nt_st_write_doc',
    config: { runtime: 'shell', script: 'printf \'{"written":true}\' > "$DEVFLOW_OUTPUT"', cwd: 'repo' },
    output: { written: true },
    fullRun: false,
  },
  decision: {
    def: 'nt_st_ship_decision',
    config: { source: 'agent', question: 'ship it?', choices: [{ label: 'send' }] },
    output: { chosen: ['send'], rationale: 'ready' },
    fullRun: true,
  },
  start: {
    def: 'nt_start',
    config: { contract: [] },
    output: {},
    fullRun: false,
  },
};

const DECISION_PICK = JSON.stringify({ choice: 'send', rationale: 'ready' });

/**
 * A probe → downstream-auto-agent chain; the probe trigger carries the
 * approval flag when `approvalOn`. Full-run probes (agent/decision) sit
 * behind a manual prep node so they are not entry-position — the creation
 * walk would otherwise start them before the test scripts their runs.
 */
const seedChain = async (kind: ProbeKind, approvalOn: boolean): Promise<string> => {
  const probe = PROBES[kind];
  const approvalTrigger = approvalOn ? { wait_for_approval: true } : {};
  if (probe.fullRun) {
    return harness.seedInlineFlow(
      [
        {
          key: 'prep',
          def: 'nt_st_write_doc',
          trigger: { type: 'manual' },
          config: { runtime: 'shell', script: "echo '{}'" },
        },
        { key: 'probe', def: probe.def, trigger: { type: 'auto', ...approvalTrigger }, config: probe.config },
        {
          key: 'next',
          def: 'nt_st_summarize',
          trigger: { type: 'auto' },
          config: { mode: 'plan', output: 'markdown', prompt: 'downstream' },
        },
      ],
      [
        { from: 'prep', to: 'probe' },
        // decision out-edges need a branch label (graph structure rule)
        { from: 'probe', to: 'next', ...(kind === 'decision' ? { label: 'send' } : {}) },
      ]
    );
  }
  const probeKey = kind === 'start' ? 'start' : 'probe';
  return harness.seedInlineFlow(
    [
      { key: probeKey, def: probe.def, trigger: { type: 'manual', ...approvalTrigger }, config: probe.config },
      {
        key: 'next',
        def: 'nt_st_summarize',
        trigger: { type: 'auto' },
        config: { mode: 'plan', output: 'markdown', prompt: 'downstream' },
      },
    ],
    [{ from: probeKey, to: 'next' }]
  );
};

type ApplyOutcomeFn = (ctx: unknown, outcome: unknown, opts?: unknown) => Promise<unknown>;

/** Drive a successful `done` outcome through the def's shared completion door
 *  (the same `applyOutcome` + `postTerminal` sequence `startNodeStage` runs). */
const driveSuccess = async (flowId: string, kind: ProbeKind): Promise<void> => {
  const probe = PROBES[kind];
  agent.drainQueue();
  if (probe.fullRun) {
    // agent: markdown body; decision: the agent-source pick
    agent.pushRun({ status: 'finished', result: kind === 'decision' ? DECISION_PICK : 'probe output body' });
    // the downstream agent's run, consumed when the probe advances
    agent.pushRun({ status: 'finished', result: 'downstream body' });
    await harness.runStage(flowId, 'probe');
    return;
  }
  const probeKey = kind === 'start' ? 'start' : 'probe';
  agent.pushRun({ status: 'finished', result: 'downstream body' });
  await harness.claimNode(flowId, probeKey, 'runFromPending');
  const ctx = await flowEngine.ctx(flowId);
  const def = await flowEngine.defOf(flowId, probeKey);
  const apply = (def as unknown as { applyOutcome: ApplyOutcomeFn }).applyOutcome.bind(def);
  await apply(ctx, {
    status: 'done',
    output: probe.output,
    event: 'probe finished',
    reply: 'done',
  });
  await flowEngine.postTerminal(flowId, probeKey);
};

describe('generic approval gate (node-trigger-approval-split plan §3)', () => {
  test.each(['agent', 'http', 'script', 'decision', 'start'] as const)(
    '%s: approval off — a successful outcome finishes done, finalizes, and advances',
    async kind => {
      const flowId = await seedChain(kind, false);
      await driveSuccess(flowId, kind);

      expect(await harness.nodeStatus(flowId, kind === 'start' ? 'start' : 'probe')).toBe('done');
      // the follow-on ran: the downstream auto agent advanced (and finished)
      await until(async () => (await harness.nodeStatus(flowId, 'next')) === 'done', 'the downstream agent to run');
    },
    15_000
  );

  test.each(['agent', 'http', 'script', 'decision', 'start'] as const)(
    '%s: approval on — a successful outcome holds at awaiting_approval and does not advance',
    async kind => {
      const flowId = await seedChain(kind, true);
      await driveSuccess(flowId, kind);

      expect(await harness.nodeStatus(flowId, kind === 'start' ? 'start' : 'probe')).toBe('awaiting_approval');
      expect(await harness.nodeStatus(flowId, 'next')).toBe('pending');
      // the lifecycle note names the hold
      const probeKey = kind === 'start' ? 'start' : 'probe';
      const lifecycle = await harness.events(flowId, { nodeKey: probeKey, type: 'lifecycle' });
      expect(lifecycle.some(e => e.message.includes('awaiting approval'))).toBe(true);
    },
    15_000
  );

  test.each(['agent', 'http', 'script', 'decision', 'start'] as const)(
    '%s: approval on — the generic approve_node finalizes and advances',
    async kind => {
      const flowId = await seedChain(kind, true);
      const probeKey = kind === 'start' ? 'start' : 'probe';
      await driveSuccess(flowId, kind);
      expect(await harness.nodeStatus(flowId, probeKey)).toBe('awaiting_approval');

      agent.pushRun({ status: 'finished', result: 'downstream body' });
      await flowEngine.approvals.approveNode(flowId, probeKey);

      expect(await harness.nodeStatus(flowId, probeKey)).toBe('approved');
      await until(
        async () => (await harness.nodeStatus(flowId, 'next')) === 'done',
        'the downstream agent to run after approval'
      );
    },
    15_000
  );

  test.each(['agent', 'http', 'script', 'decision', 'start'] as const)(
    '%s: a failed outcome never holds (even with the gate on)',
    async kind => {
      const flowId = await seedChain(kind, true);
      const probeKey = kind === 'start' ? 'start' : 'probe';
      agent.drainQueue();
      agent.pushRun({ status: 'finished', result: 'unused' });

      await harness.claimNode(flowId, probeKey, 'runFromPending');
      const ctx = await flowEngine.ctx(flowId);
      const def = await flowEngine.defOf(flowId, probeKey);
      const apply = (def as unknown as { applyOutcome: ApplyOutcomeFn }).applyOutcome.bind(def);
      await apply(ctx, {
        status: 'failed',
        output: {},
        event: 'probe failed',
        reply: 'the probe failed',
      });
      await flowEngine.postTerminal(flowId, probeKey);

      expect(await harness.nodeStatus(flowId, probeKey)).toBe('failed');
      expect(await harness.nodeStatus(flowId, 'next')).toBe('pending');
    },
    15_000
  );

  test('pinned invariant: a held node is not terminal success — postTerminal neither fires afterSuccess effects nor advances', async () => {
    const flowId = await seedChain('agent', true);
    await driveSuccess(flowId, 'agent');
    expect(await harness.nodeStatus(flowId, 'probe')).toBe('awaiting_approval');

    // the call the terminal-success dispatch would make — a held node must
    // ignore it (awaiting_approval ∉ NODE_TERMINAL_SUCCESS_STATUSES)
    await flowEngine.postTerminal(flowId, 'probe');

    expect(await harness.nodeStatus(flowId, 'probe')).toBe('awaiting_approval');
    expect(await harness.nodeStatus(flowId, 'next')).toBe('pending');
  }, 15_000);

  test('run attribution: approving lands the follow-on on the downstream debounced-comments listener, not the approving node', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        {
          key: 'probe',
          def: 'nt_st_summarize',
          trigger: { type: 'manual', wait_for_approval: true },
          config: { mode: 'plan', output: 'markdown', prompt: 'write' },
        },
        {
          key: 'listener',
          def: 'nt_st_summarize',
          trigger: { type: 'debounced', minutes: 10, wait_for: 'comments' },
          config: { mode: 'plan', output: 'markdown', prompt: 'listen' },
        },
      ],
      [{ from: 'probe', to: 'listener' }]
    );
    agent.drainQueue();
    await harness.claimNode(flowId, 'probe', 'runFromPending');
    const ctx = await flowEngine.ctx(flowId);
    const def = await flowEngine.defOf(flowId, 'probe');
    const apply = (def as unknown as { applyOutcome: ApplyOutcomeFn }).applyOutcome.bind(def);
    await apply(ctx, { status: 'done', output: { markdown: 'hello' }, event: 'probe finished', reply: 'done' });
    expect(await harness.nodeStatus(flowId, 'probe')).toBe('awaiting_approval');
    expect(await harness.nodeStatus(flowId, 'listener')).toBe('pending');

    await flowEngine.approvals.approveNode(flowId, 'probe');

    // the first downstream node the engine will actually start is the
    // debounced-comments listener — approval arms its quiet window there
    await until(
      async () => (await harness.nodeStatus(flowId, 'listener')) === 'waiting',
      'the listener to arm after the approval'
    );
    expect(await harness.nodeStatus(flowId, 'probe')).toBe('approved');
  }, 15_000);

  test('start: manual + gate on — Run then Approve are separate, and the published values precede the approval', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        {
          key: 'start',
          def: 'nt_start',
          trigger: { type: 'manual', wait_for_approval: true },
          config: { contract: [] },
        },
        {
          key: 'next',
          def: 'nt_st_summarize',
          trigger: { type: 'auto' },
          config: { mode: 'plan', output: 'markdown', prompt: 'downstream' },
        },
      ],
      [{ from: 'start', to: 'next' }]
    );

    agent.drainQueue();
    // the panel's Run path (a manual trigger is never started by the stage walk)
    await flowEngine.runNodeManual(flowId, 'start');
    await until(
      async () => (await harness.nodeStatus(flowId, 'start')) === 'awaiting_approval',
      'the gated start to run and hold'
    );
    expect(await harness.nodeOutput(flowId, 'start')).toEqual({});
    expect(await harness.nodeStatus(flowId, 'next')).toBe('pending');

    agent.pushRun({ status: 'finished', result: 'downstream body' });
    await flowEngine.approvals.approveNode(flowId, 'start');
    expect(await harness.nodeStatus(flowId, 'start')).toBe('approved');
    await until(
      async () => (await harness.nodeStatus(flowId, 'next')) === 'done',
      "the downstream agent to run after the start's approval"
    );
  }, 15_000);
});
