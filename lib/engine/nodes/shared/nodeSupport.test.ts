/**
 * NodeSupport artifact queries — ordering must match "newest first" so
 * `latestArtifact` and plan/build consumers see the approved version.
 *
 * Isolated temp SQLite DB (AGENTS.md §1).
 */
import { testAll, testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../../../tests/helpers/testDatabase';

assignTestDatabase();

beforeAll(resetTestDatabase);
const { NodeSupport } = await import('./nodeSupport');
const { engineParts } = await import('@/lib/composition/container');
const { ConflictError, ValidationError } = await import('../../../errors');
const { RunSupersededError } = await import('../../errors/runSupersededError');

const now = () => new Date().toISOString();

const seedPlanNode = async (flowId: string): Promise<string> => {
  const taskId = `task_${flowId}`;
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    taskId,
    'generic',
    `TST-${flowId}`,
    'node-support test',
    'open',
    'task',
    'P2'
  );
  await testRun(
    `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
    flowId,
    taskId,
    'node-support test',
    'active',
    now(),
    now()
  );
  const nodeId = `node_${flowId}`;
  await testRun(
    `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    nodeId,
    flowId,
    'plan',
    'plan',
    'awaiting_approval',
    now(),
    now()
  );
  return nodeId;
};

describe('NodeSupport — plan artifact ordering (CR-270)', () => {
  const support = new NodeSupport(engineParts.transitions);

  it('latestArtifact and artifactsOfKind return newest plan versions first', async () => {
    const flowId = 'flw_art_order';
    const nodeId = await seedPlanNode(flowId);

    await support.saveArtifact(nodeId, flowId, 'plan', '# Plan v1', { steps: [] });
    await support.saveArtifact(nodeId, flowId, 'plan', '# Plan v2', { steps: [] });
    await support.saveArtifact(nodeId, flowId, 'plan', '# Plan v3', { steps: [] });

    const latest = await support.latestArtifact(flowId, 'plan', { nodeType: 'plan' });
    expect(latest?.version).toBe(3);
    expect(latest?.content).toBe('# Plan v3');

    const all = await support.artifactsOfKind(flowId, 'plan', { nodeType: 'plan' });
    expect(all.map(a => a.version)).toEqual([3, 2, 1]);
  });

  it('nodeId scoping isolates two instances of the same kind (T10)', async () => {
    const flowId = 'flw_art_scope';
    const nodeA = await seedPlanNode(flowId);
    const nodeB = 'node_flw_art_scope_b';
    await testRun(
      `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      nodeB,
      flowId,
      'plan_b',
      'plan',
      'awaiting_approval',
      now(),
      now()
    );

    await support.saveArtifact(nodeA, flowId, 'plan', '# A v1', { steps: [] });
    await support.saveArtifact(nodeB, flowId, 'plan', '# B v1', { steps: [] });
    await support.saveArtifact(nodeB, flowId, 'plan', '# B v2', { steps: [] });

    // versions are per (nodeId, kind): B's second save does not touch A's row
    expect((await support.latestArtifact(flowId, 'plan', { nodeId: nodeA }))?.content).toBe('# A v1');
    expect((await support.latestArtifact(flowId, 'plan', { nodeId: nodeA }))?.version).toBe(1);
    expect((await support.latestArtifact(flowId, 'plan', { nodeId: nodeB }))?.content).toBe('# B v2');
    expect((await support.latestArtifact(flowId, 'plan', { nodeId: nodeB }))?.version).toBe(2);
    expect(await support.latestArtifact(flowId, 'plan', { nodeId: 'node_absent' })).toBeNull();
    expect((await support.artifactsOfKind(flowId, 'plan', { nodeId: nodeB })).map(a => a.content)).toEqual([
      '# B v2',
      '# B v1',
    ]);
  });
});

describe('NodeSupport — startup run rows', () => {
  const support = new NodeSupport(engineParts.transitions);

  it('registerStartupRun is idempotent and persistRun upgrades the placeholder', async () => {
    const flowId = 'flw_startup_run';
    const nodeId = await seedPlanNode(flowId);
    await testRun(`UPDATE nodes SET status='running', attempt_id='att_test' WHERE id=$1`, nodeId);

    await support.registerStartupRun(flowId, nodeId, 'att_test');
    await support.registerStartupRun(flowId, nodeId, 'att_test');

    const pending = await testGet<{ agent_ref: string; run_ref: string; status: string }>(
      `SELECT agent_ref, run_ref, status FROM runs WHERE node_id=$1 AND status='running'`,
      nodeId
    );
    expect(pending).toMatchObject({
      agent_ref: 'pending',
      run_ref: 'att_test',
      status: 'running',
    });

    const runRowId = await support.persistRun(flowId, nodeId, 'agt_real', 'run_real');
    const upgraded = await testGet<{ id: string; agent_ref: string; run_ref: string }>(
      `SELECT id, agent_ref, run_ref FROM runs WHERE id=$1`,
      runRowId
    );
    expect(upgraded).toMatchObject({ agent_ref: 'agt_real', run_ref: 'run_real' });
    expect(await support.lastAgentId(nodeId)).toBe('agt_real');
  });

  it('a superseded run’s persistRun/registerStartupRun never closes the successor’s rows (T05)', async () => {
    const flowId = 'flw_startup_supersede';
    const nodeId = await seedPlanNode(flowId);
    await testRun(`UPDATE nodes SET status='pending', attempt_id=NULL WHERE id=$1`, nodeId);
    const first = await engineParts.transitions.claim(flowId, 'plan', 'runFromPending');
    await support.registerStartupRun(flowId, nodeId, first.attemptId, 'tok_first');
    // cancel + retry: the successor attempt registers its own placeholder
    await engineParts.transitions.apply(flowId, 'plan', 'cancel');
    const second = await engineParts.transitions.claim(flowId, 'plan', 'retry');
    await support.registerStartupRun(flowId, nodeId, second.attemptId, 'tok_second');

    // the superseded run finishes starting late…
    await expect(support.registerStartupRun(flowId, nodeId, first.attemptId)).rejects.toThrow(RunSupersededError);
    // …and its run-row upgrade is refused the same way
    await expect(
      support.persistRun(flowId, nodeId, 'agt_stale', 'run_stale', 'tok_first', first.attemptId)
    ).rejects.toThrow(RunSupersededError);

    // the successor's placeholder survived both late writes, still running
    const rows = await testAll<{ run_ref: string; status: string; api_token: string | null }>(
      `SELECT run_ref, status, api_token FROM runs WHERE node_id=$1 AND status='running'`,
      nodeId
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ run_ref: second.attemptId, status: 'running', api_token: 'tok_second' });

    // the successor's own upgrade still lands
    const runRowId = await support.persistRun(flowId, nodeId, 'agt_real', 'run_real2', 'tok_second', second.attemptId);
    expect(runRowId).toBeTruthy();
    expect(await support.lastAgentId(nodeId)).toBe('agt_real');
  });

  it('concurrent register+persist of one attempt leave exactly one running row (T25)', async () => {
    const flowId = 'flw_startup_concurrent';
    const nodeId = await seedPlanNode(flowId);
    await testRun(`UPDATE nodes SET status='running', attempt_id='att_conc' WHERE id=$1`, nodeId);

    await Promise.all([
      support.registerStartupRun(flowId, nodeId, 'att_conc', 'tok_conc'),
      support.registerStartupRun(flowId, nodeId, 'att_conc', 'tok_conc'),
      support.registerStartupRun(flowId, nodeId, 'att_conc', 'tok_conc'),
    ]);
    const placeholders = await testAll<{ run_ref: string }>(
      `SELECT run_ref FROM runs WHERE node_id=$1 AND status='running'`,
      nodeId
    );
    expect(placeholders).toEqual([{ run_ref: 'att_conc' }]);

    const ids = await Promise.all([
      support.persistRun(flowId, nodeId, 'agt_conc', 'run_conc', 'tok_conc', 'att_conc'),
      support.persistRun(flowId, nodeId, 'agt_conc', 'run_conc', 'tok_conc', 'att_conc'),
      support.persistRun(flowId, nodeId, 'agt_conc', 'run_conc', 'tok_conc', 'att_conc'),
    ]);
    expect(new Set(ids).size).toBe(1);

    const rows = await testAll<{ run_ref: string; status: string }>(
      `SELECT run_ref, status FROM runs WHERE node_id=$1 AND status='running'`,
      nodeId
    );
    expect(rows).toEqual([{ run_ref: 'run_conc', status: 'running' }]);

    // an idempotent re-persist of the same run returns the same row
    expect(await support.persistRun(flowId, nodeId, 'agt_conc', 'run_conc', 'tok_conc', 'att_conc')).toBe(ids[0]);
  });
});

describe('NodeSupport.claim (Task 17)', () => {
  const support = new NodeSupport(engineParts.transitions);

  it('stamps attempt_id and rejects a second concurrent claim', async () => {
    const flowId = 'flw_claim';
    const nodeId = await seedPlanNode(flowId);
    await testRun(`UPDATE nodes SET status='pending' WHERE id=$1`, nodeId);

    const { attemptId } = await engineParts.transitions.claim(flowId, 'plan', 'runFromPending');
    expect(attemptId.startsWith('att_')).toBe(true);
    expect(
      await testGet<{ status: string; attempt_id: string }>(`SELECT status, attempt_id FROM nodes WHERE id=$1`, nodeId)
    ).toMatchObject({ status: 'running', attempt_id: attemptId });

    await expect(engineParts.transitions.claim(flowId, 'plan', 'runFromPending')).rejects.toThrow(ConflictError);
  });

  it('applyTransition moves status only from declared sources', async () => {
    const flowId = 'flw_transition';
    await seedPlanNode(flowId);
    await support.applyTransition(flowId, 'plan', 'approve');
    expect(
      await testGet<{ status: string; attempt_id: null }>(
        `SELECT status, attempt_id FROM nodes WHERE flow_id=$1 AND node_key='plan'`,
        flowId
      )
    ).toMatchObject({ status: 'approved', attempt_id: null });
  });

  it('setNode refuses status keys — status writes belong to the authority', async () => {
    const flowId = 'flw_refuse';
    const nodeId = await seedPlanNode(flowId);
    await expect(support.setNode(nodeId, { status: 'done' })).rejects.toThrow(/TransitionAuthority/);
  });
});

describe('NodeSupport.setNode — JSONB text→jsonb cast parity', () => {
  const support = new NodeSupport(engineParts.transitions);

  it('parses pre-serialized JSON text for input/output/config so the column stores an object', async () => {
    const flowId = 'flw_json_cast';
    const nodeId = await seedPlanNode(flowId);
    await support.setNode(nodeId, {
      input: JSON.stringify({ prompt: 'hello' }),
      output: JSON.stringify({ answer: 42 }),
      config: JSON.stringify({ snapshot: true }),
    });
    const node = await support.nodeByKey(flowId, 'plan');
    expect(node.input).toEqual({ prompt: 'hello' });
    expect(node.output).toEqual({ answer: 42 });
    expect(node.config).toEqual({ snapshot: true });
  });

  it('throws ValidationError on invalid JSON text for a JSONB column', async () => {
    const flowId = 'flw_json_bad';
    const nodeId = await seedPlanNode(flowId);
    await expect(support.setNode(nodeId, { input: '{not json' })).rejects.toThrow(ValidationError);
  });

  it('maps raw-era snake_case column keys onto Prisma field names', async () => {
    const flowId = 'flw_col_names';
    const nodeId = await seedPlanNode(flowId);
    await support.setNode(nodeId, { agent_id: 'agt_x' });
    expect(
      (await testGet<{ agent_id: string | null }>(`SELECT agent_id FROM nodes WHERE id=$1`, nodeId))?.agent_id
    ).toBe('agt_x');
  });
});

describe('NodeSupport — comment queries and agent reply effects', () => {
  const support = new NodeSupport(engineParts.transitions);

  /** Seed an open comment row with an explicit timestamp (ordering control). */
  const seedOpenComment = async (
    flowId: string,
    id: string,
    overrides: { mrIid?: number; discussionId?: string; createdAt?: string } = {}
  ) => {
    await testRun(
      `INSERT INTO comments (id, flow_id, mr_iid, discussion_id, author, body, file_path, line, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      id,
      flowId,
      overrides.mrIid ?? null,
      overrides.discussionId ?? `d_${id}`,
      'reviewer',
      `comment ${id}`,
      null,
      null,
      'open',
      overrides.createdAt ?? now(),
      now()
    );
  };

  it('openComments orders deterministically by created_at then id (G12)', async () => {
    const flowId = 'flw_comments_order';
    await seedPlanNode(flowId);
    // insertion order shuffled against both sort keys: id ASC is the tie-break,
    // created_at ASC is primary regardless of insertion order
    await seedOpenComment(flowId, 'gl_2', { createdAt: '2026-11-04T10:00:00.000Z' });
    await seedOpenComment(flowId, 'gl_1', { createdAt: '2026-11-04T10:00:00.000Z' });
    await seedOpenComment(flowId, 'gl_4', { createdAt: '2026-11-03T09:00:00.000Z' });
    await seedOpenComment(flowId, 'gl_3', { createdAt: '2026-11-05T08:00:00.000Z' });

    expect((await support.openComments(flowId)).map(c => c.id)).toEqual(['gl_4', 'gl_1', 'gl_2', 'gl_3']);
    expect((await support.openComments(flowId, 42)).map(c => c.id)).toEqual([]);
  });

  it('resolveComments marks every given row resolved-by-agent and no-ops on empty', async () => {
    const flowId = 'flw_comments_resolve';
    await seedPlanNode(flowId);
    await seedOpenComment(flowId, 'gl_10', { mrIid: 7 });
    await seedOpenComment(flowId, 'gl_11', { mrIid: 7 });
    await seedOpenComment(flowId, 'gl_12', { mrIid: 7 });

    await support.resolveComments([]);

    await support.resolveComments(['gl_10', 'gl_11']);
    expect(
      await testAll<{ id: string; status: string; resolved_by: string }>(
        `SELECT id, status, resolved_by FROM comments WHERE flow_id=$1 ORDER BY id`,
        flowId
      )
    ).toEqual([
      { id: 'gl_10', status: 'resolved', resolved_by: 'agent' },
      { id: 'gl_11', status: 'resolved', resolved_by: 'agent' },
      { id: 'gl_12', status: 'open', resolved_by: null },
    ]);
    // the single-row method delegates to the same batch path
    await support.resolveComment('gl_12');
    expect(
      await testGet<{ status: string; resolved_by: string }>(
        `SELECT status, resolved_by FROM comments WHERE id=$1`,
        'gl_12'
      )
    ).toEqual({ status: 'resolved', resolved_by: 'agent' });
  });

  it('recordAgentReply inserts the posted note closed-by-agent and skips raced ingests (G10)', async () => {
    const flowId = 'flw_agent_reply';
    await seedPlanNode(flowId);

    await support.recordAgentReply({
      flowId,
      mrIid: 42,
      discussionId: 'd_note_thread',
      body: 'Fixed by renaming the variable.',
      note: { id: 'gl_777', author: 'ai-bot', createdAt: '2026-11-05T12:00:00.000Z' },
    });
    const row = await testGet<{
      id: string;
      status: string;
      resolved_by: string;
      author: string;
      body: string;
      discussion_id: string;
      created_at: Date;
    }>(`SELECT id, status, resolved_by, author, body, discussion_id, created_at FROM comments WHERE id='gl_777'`);
    expect(row && { ...row, created_at: row.created_at.toISOString() }).toEqual({
      id: 'gl_777',
      status: 'resolved',
      resolved_by: 'agent',
      author: 'ai-bot',
      body: 'Fixed by renaming the variable.',
      discussion_id: 'd_note_thread',
      created_at: '2026-11-05T12:00:00.000Z',
    });

    // the poller raced: the same note already arrived via ingest
    await testRun(
      `INSERT INTO comments (id, flow_id, mr_iid, discussion_id, author, body, status, created_at, updated_at)
            VALUES ('gl_778', $1, 42, 'd_2', 'ai-bot', 'poller beat us', 'open', $2, $3)`,
      flowId,
      now(),
      now()
    );
    await support.recordAgentReply({
      flowId,
      mrIid: 42,
      discussionId: 'd_2',
      body: 'poller copy',
      note: { id: 'gl_778', author: 'ai-bot', createdAt: now() },
    });
    expect(
      await testGet<{ status: string; body: string }>(`SELECT status, body FROM comments WHERE id='gl_778'`)
    ).toEqual({ status: 'open', body: 'poller beat us' });
  });
});

describe('NodeSupport.addNodeMessage — engine assistant seam (D9)', () => {
  const support = new NodeSupport(engineParts.transitions);

  it('writes the reply-envelope question as an assistant row on the main conversation (thread null)', async () => {
    const flowId = 'flw_node_msg';
    await seedPlanNode(flowId);

    await support.addNodeMessage(flowId, 'plan', 'Which auth flow should I use?');

    expect(
      await testGet<{ node_key: string; role: string; thread: string | null; content: string }>(
        `SELECT node_key, role, thread, content FROM messages WHERE flow_id=$1`,
        flowId
      )
    ).toEqual({
      node_key: 'plan',
      role: 'assistant',
      thread: null,
      content: 'Which auth flow should I use?',
    });
  });
});
