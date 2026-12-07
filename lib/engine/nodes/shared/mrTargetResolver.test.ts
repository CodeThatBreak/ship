/**
 * Branch-fact correctness: MR target resolution and comment scoping.
 */
import { testAll, testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../../../tests/helpers/testDatabase';

assignTestDatabase();

const { branchStore } = await import('../kinds/build/branchStore');
const { MrTargetResolver } = await import('./mrTargetResolver/mrTargetResolver');
const { NodeSupport } = await import('./nodeSupport');
const { engineParts } = await import('@/lib/composition/container');
const { registerFakeGitHost } = await import('@/tests/helpers/fakeGitHost');

let git: import('@/tests/helpers/fakeGitHost').FakeGitHost;

beforeAll(async () => {
  await resetTestDatabase();
  git = registerFakeGitHost();
});

const now = () => new Date().toISOString();

const seed = async () => {
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    'task_1',
    'generic',
    'TST-1',
    'mr target',
    'open',
    'story',
    'P2'
  );
  await testRun(
    `INSERT INTO flows (id, task_id, name, status, execution_mode, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    'flw_1',
    'task_1',
    'test',
    'active',
    'cloud',
    now(),
    now()
  );
  await branchStore.upsert('flw_1', 'backend', {
    title: 'Backend',
    mrIid: 42,
    gitBranch: 'custom/pattern-backend',
  });
  await testRun(
    `INSERT INTO comments (id, flow_id, mr_iid, discussion_id, author, body, file_path, line, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    'c1',
    'flw_1',
    42,
    'd1',
    'dev',
    'fix backend',
    null,
    null,
    'open',
    now(),
    now()
  );
  await testRun(
    `INSERT INTO comments (id, flow_id, mr_iid, discussion_id, author, body, file_path, line, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    'c2',
    'flw_1',
    99,
    'd2',
    'dev',
    'other mr',
    null,
    null,
    'open',
    now(),
    now()
  );
  return {
    ctx: {
      flow: { id: 'flw_1', taskId: 'task_1', mrIid: null, mrBranch: null },
      task: { key: 'TST-1', issueType: 'story' },
    },
  } as never;
};

/** A flow with no branch facts yet (the host-adoption tests seed rows as needed). */
const seedHostFlow = async (flowId: string) => {
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    `task_${flowId}`,
    'generic',
    flowId.toUpperCase(),
    'host adoption',
    'open',
    'story',
    'P2'
  );
  await testRun(
    `INSERT INTO flows (id, task_id, name, status, execution_mode, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    flowId,
    `task_${flowId}`,
    flowId,
    'active',
    'cloud',
    now(),
    now()
  );
  return {
    flow: {
      id: flowId,
      taskId: `task_${flowId}`,
      mrIid: null,
      mrBranch: null,
      repoUrl: null,
      executionMode: 'cloud',
    },
    task: { key: flowId.toUpperCase(), issueType: 'story' },
  } as never;
};

/** A host resolver that fails the test the moment the host is consulted. */
const throwingHost = {
  forRepo: async (): Promise<never> => {
    throw new Error('host consulted. Resolution must stay DB-only');
  },
};

const branchRow = async (flowId: string, name: string) =>
  testGet<{ mr_iid: number | null; mr_url: string | null; git_branch: string | null; status: string }>(
    `SELECT mr_iid, mr_url, git_branch, status FROM branches WHERE flow_id = $1 AND name = $2`,
    flowId,
    name
  );

const flowEvents = async (flowId: string) =>
  testAll<{ message: string | null }>(`SELECT message FROM events WHERE flow_id = $1`, flowId);

describe('MrTargetResolver', () => {
  it('uses persisted git_branch instead of built-in naming', async () => {
    const { ctx } = await seed();
    const resolver = new MrTargetResolver(new NodeSupport(engineParts.transitions));
    const target = await resolver.resolve(ctx, 'backend');
    expect(target.mrIid).toBe(42);
    expect(target.mrBranch).toBe('custom/pattern-backend');
  });

  it('uses the branch fact name when no persisted git ref exists', async () => {
    await branchStore.upsert('flw_1', 'frontend', { mrIid: 43 });
    const resolver = new MrTargetResolver(new NodeSupport(engineParts.transitions));
    const ctx = {
      flow: { id: 'flw_1', taskId: 'task_1', mrIid: null, mrBranch: null },
      task: { key: 'TST-1', issueType: 'story' },
    } as never;
    const target = await resolver.resolve(ctx, 'frontend');
    expect(target.mrIid).toBe(43);
    expect(target.mrBranch).toBe('frontend');
  });

  it('falls back to the most recent branch-row MR when the flow has no MR yet', async () => {
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'task_4',
      'generic',
      'TST-4',
      'fallback',
      'open',
      'story',
      'P2'
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, execution_mode, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'flw_4',
      'task_4',
      'test4',
      'active',
      'cloud',
      now(),
      now()
    );
    await branchStore.upsert('flw_4', 'backend', {
      title: 'Backend',
      mrIid: 42,
    });
    const resolver = new MrTargetResolver(new NodeSupport(engineParts.transitions));
    const ctx = {
      flow: { id: 'flw_4', taskId: 'task_4', mrIid: null, mrBranch: null },
      task: { key: 'TST-4', issueType: 'story' },
    } as never;
    // no throw — the change_request fact fallback resolves the branch's MR
    const target = await resolver.resolve(ctx);
    expect(target.mrIid).toBe(42);
    expect(target.mrBranch).toBe('backend');
  });

  it('still throws when neither the flow nor any branch row carries an MR', async () => {
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'task_3',
      'generic',
      'TST-3',
      'no mr',
      'open',
      'story',
      'P2'
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, execution_mode, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'flw_3',
      'task_3',
      'test3',
      'active',
      'cloud',
      now(),
      now()
    );
    const resolver = new MrTargetResolver(new NodeSupport(engineParts.transitions));
    const ctx = {
      flow: { id: 'flw_3', taskId: 'task_3', mrIid: null, mrBranch: null },
      task: { key: 'TST-3', issueType: 'story' },
    } as never;
    await expect(resolver.resolve(ctx)).rejects.toThrow(/[Nn]ame a branch with an open MR or run a build first/);
  });

  it('never consults the host when the branch fact already carries an MR', async () => {
    const ctx = await seedHostFlow('flw_h1');
    await branchStore.upsert('flw_h1', 'fast-path', { mrIid: 42, gitBranch: 'custom/fast' });
    const resolver = new MrTargetResolver(new NodeSupport(engineParts.transitions), undefined, undefined, throwingHost);
    const target = await resolver.resolve(ctx, 'fast-path');
    expect(target.mrIid).toBe(42);
    expect(target.mrBranch).toBe('custom/fast');
  });

  it('adopts an open host MR into an existing MR-less branch fact', async () => {
    const ctx = await seedHostFlow('flw_h2');
    await branchStore.upsert('flw_h2', 'adopt-row', { title: 'Adopt row' });
    const mrNumber = git.addChangeRequest({ sourceBranch: 'adopt-row', targetBranch: 'main' });
    const resolver = new MrTargetResolver(new NodeSupport(engineParts.transitions));
    const target = await resolver.resolve(ctx, 'adopt-row');
    expect(target).toEqual({ mrIid: mrNumber, mrBranch: 'adopt-row' });
    const row = await branchRow('flw_h2', 'adopt-row');
    expect(row).toEqual({
      mr_iid: mrNumber,
      mr_url: `https://git.example.com/o/r/-/merge_requests/${mrNumber}`,
      git_branch: 'adopt-row',
      status: 'done',
    });
    const events = await flowEvents('flw_h2');
    expect(events).toHaveLength(1);
    expect(events[0]?.message).toContain(`Change request adopted for branch adopt-row`);
  });

  it('creates a new branch fact when the branch exists only on the host', async () => {
    const ctx = await seedHostFlow('flw_h3');
    const mrNumber = git.addChangeRequest({ sourceBranch: 'external-only', targetBranch: 'main' });
    const resolver = new MrTargetResolver(new NodeSupport(engineParts.transitions));
    const target = await resolver.resolve(ctx, 'external-only');
    expect(target).toEqual({ mrIid: mrNumber, mrBranch: 'external-only' });
    const row = await branchRow('flw_h3', 'external-only');
    expect(row).toEqual({
      mr_iid: mrNumber,
      mr_url: `https://git.example.com/o/r/-/merge_requests/${mrNumber}`,
      git_branch: 'external-only',
      status: 'done',
    });
    expect(await flowEvents('flw_h3')).toHaveLength(1);
  });

  it('ignores non-open host MRs: typed error, no adoption, no event', async () => {
    const ctx = await seedHostFlow('flw_h4');
    git.addChangeRequest({ sourceBranch: 'merged-only', targetBranch: 'main', state: 'merged' });
    const resolver = new MrTargetResolver(new NodeSupport(engineParts.transitions));
    await expect(resolver.resolve(ctx, 'merged-only')).rejects.toThrow(
      /no open MR on the git host for branch merged-only/
    );
    expect(await branchRow('flw_h4', 'merged-only')).toBeUndefined();
    expect(await flowEvents('flw_h4')).toHaveLength(0);
  });

  it("prefers the open MR targeting the repo's default branch", async () => {
    const ctx = await seedHostFlow('flw_h5');
    git.addChangeRequest({ sourceBranch: 'two-open', targetBranch: 'feature-x' });
    const mainNumber = git.addChangeRequest({ sourceBranch: 'two-open', targetBranch: 'main' });
    const resolver = new MrTargetResolver(new NodeSupport(engineParts.transitions));
    const target = await resolver.resolve(ctx, 'two-open');
    expect(target.mrIid).toBe(mainNumber);
    const events = await flowEvents('flw_h5');
    expect(events).toHaveLength(1);
    expect(events[0]?.message).toContain(`merge_requests/${mainNumber}`);
  });

  it('propagates host failures unchanged — no adoption, no event', async () => {
    const ctx = await seedHostFlow('flw_h6');
    const resolver = new MrTargetResolver(new NodeSupport(engineParts.transitions), undefined, undefined, throwingHost);
    await expect(resolver.resolve(ctx, 'loud-host')).rejects.toThrow('host consulted. Resolution must stay DB-only');
    expect(await branchRow('flw_h6', 'loud-host')).toBeUndefined();
    expect(await flowEvents('flw_h6')).toHaveLength(0);
  });

  it('the unnamed fallback stays DB-only and never contacts the host', async () => {
    const ctx = await seedHostFlow('flw_h7');
    const resolver = new MrTargetResolver(new NodeSupport(engineParts.transitions), undefined, undefined, throwingHost);
    await expect(resolver.resolve(ctx)).rejects.toThrow(/[Nn]ame a branch with an open MR or run a build first/);
  });

  it('re-resolving an adopted branch takes the DB fast path — one event only', async () => {
    const ctx = await seedHostFlow('flw_h8');
    const mrNumber = git.addChangeRequest({ sourceBranch: 'adopt-fast', targetBranch: 'main' });
    const resolver = new MrTargetResolver(new NodeSupport(engineParts.transitions));
    const first = await resolver.resolve(ctx, 'adopt-fast');
    expect(first.mrIid).toBe(mrNumber);
    // The host MR goes merged: a host re-consultation would now find no open
    // MR and throw — only the DB fast path can still resolve the fact.
    git.mergeMr(mrNumber);
    const second = await resolver.resolve(ctx, 'adopt-fast');
    expect(second).toEqual(first);
    expect(await flowEvents('flw_h8')).toHaveLength(1);
  });

  it('openComments filters by mr_iid', async () => {
    const support = new NodeSupport(engineParts.transitions);
    const flowId = 'flw_2';
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'task_2',
      'generic',
      'TST-2',
      'comments',
      'open',
      'story',
      'P2'
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, execution_mode, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      flowId,
      'task_2',
      'test2',
      'active',
      'cloud',
      now(),
      now()
    );
    await testRun(
      `INSERT INTO comments (id, flow_id, mr_iid, discussion_id, author, body, file_path, line, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      'c1b',
      flowId,
      42,
      'd1',
      'dev',
      'fix backend',
      null,
      null,
      'open',
      now(),
      now()
    );
    await testRun(
      `INSERT INTO comments (id, flow_id, mr_iid, discussion_id, author, body, file_path, line, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      'c2b',
      flowId,
      99,
      'd2',
      'dev',
      'other mr',
      null,
      null,
      'open',
      now(),
      now()
    );
    expect(await support.openComments(flowId, 42)).toHaveLength(1);
    expect(await support.openComments(flowId, 99)).toHaveLength(1);
    expect(await support.openComments(flowId)).toHaveLength(2);
  });
});
