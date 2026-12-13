/**
 * Merge-request service: gate/review reset must not clobber running nodes.
 */
import { testGet, testRun } from '@/tests/helpers/rawTestDb';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { localGit } from '../../../../git/local/localGit';
import { assignTestDatabase, resetTestDatabase } from '../../../../../tests/helpers/testDatabase';
import { CommitError } from './errors';
import { isCommitError } from './utils/isCommitError';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';

assignTestDatabase();

beforeAll(resetTestDatabase);
const { MergeRequestService } = await import('./mergeRequestService/mergeRequestService');

const now = () => new Date().toISOString();

describe('MergeRequestService.resetGateReview', () => {
  it('skips running nodes and missing keys', async () => {
    const flowId = 'flw_reset';
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'task_r',
      'generic',
      'TST-R',
      'reset test',
      'open',
      'task',
      'P2'
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
      flowId,
      'task_r',
      'reset',
      'active',
      now(),
      now()
    );
    await testRun(
      `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'n_gate',
      flowId,
      'ci_gate',
      'pipeline',
      'running',
      now(),
      now()
    );
    await testRun(
      `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'n_review',
      flowId,
      'ai_review',
      'review',
      'done',
      now(),
      now()
    );
    const svc = new MergeRequestService();
    await svc.resetGateReview(flowId, 'ci_gate', 'ai_review');
    expect((await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id=$1`, 'n_gate'))?.status).toBe(
      'running'
    );
    expect((await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id=$1`, 'n_review'))?.status).toBe(
      'pending'
    );
    await svc.resetGateReview(flowId, 'missing_gate', null);
  });
});

/**
 * T19 — push-failure classification in `create`/`createWithFixes`: hook/rebase
 * rejections become `CommitError` (bounded commit-fix callback runs); denied
 * and infra failures (incl. the bare `failed to push some refs` line) throw
 * plain errors with ZERO fix callbacks, so the journaled `mr_create` job
 * requeues with backoff (MrCreateHandler rethrows non-CommitErrors →
 * JobQueue.fail) instead of handback/failing the build.
 */
describe('MergeRequestService.createWithFixes push classification (T19)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const ctxFor = (flowId: string): FlowCtx =>
    ({
      flow: {
        id: flowId,
        mrBranch: 'feature/x',
        repoUrl: 'https://gitlab.example/g/p.git',
        executionMode: 'local',
      },
      repo: { localPath: '/repo/checkout', defaultBranch: 'main' },
      task: { key: 'TST-19', summary: 'classification test', externalUrl: 'https://example.invalid/TST-19' },
    }) as unknown as FlowCtx;

  const seedFlow = async (flowId: string): Promise<void> => {
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      `task_${flowId}`,
      'generic',
      `TST19-${flowId}`,
      'classification test',
      'open',
      'task',
      'P2'
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, execution_mode, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      flowId,
      `task_${flowId}`,
      't19',
      'active',
      'local',
      now(),
      now()
    );
  };

  const runPushFailure = async (flowId: string, pushError: string): Promise<{ caught: unknown; fixes: number }> => {
    await seedFlow(flowId);
    vi.spyOn(localGit, 'pushBranch').mockRejectedValue(new Error(pushError));
    let fixes = 0;
    let caught: unknown = null;
    try {
      await new MergeRequestService().createWithFixes(ctxFor(flowId), undefined, {
        maxAttempts: 1,
        runFix: async () => {
          fixes++;
        },
      });
    } catch (e: unknown) {
      caught = e;
    }
    return { caught, fixes };
  };

  it('hook rejection becomes CommitError and runs the bounded fix callback', async () => {
    const { caught, fixes } = await runPushFailure(
      'flw_t19_hook',
      ' ! [remote rejected] feature/x -> feature/x (pre-receive hook declined)\nerror: failed to push some refs'
    );
    expect(caught).toBeInstanceOf(CommitError);
    expect(fixes).toBe(1);
  });

  it('non-fast-forward becomes CommitError (rebase), distinct from denied/infra', async () => {
    const { caught, fixes } = await runPushFailure(
      'flw_t19_nonff',
      ' ! [rejected] feature/x -> feature/x (fetch first)\nerror: failed to push some refs\nhint: tip of your current branch is behind (non-fast-forward)'
    );
    expect(caught).toBeInstanceOf(CommitError);
    expect(fixes).toBe(1);
  });

  it('permission denied throws a plain error with zero fix callbacks (job requeues)', async () => {
    const { caught, fixes } = await runPushFailure(
      'flw_t19_denied',
      "remote: GitLab: You are not allowed to push code to protected branch 'main'\nerror: failed to push some refs"
    );
    expect(caught).toBeInstanceOf(Error);
    expect(isCommitError(caught)).toBe(false);
    expect(fixes).toBe(0);
  });

  it('network failure throws a plain error with zero fix callbacks (job requeues)', async () => {
    const { caught, fixes } = await runPushFailure(
      'flw_t19_network',
      'ssh: connect to host gitlab.example port 22: No route to host'
    );
    expect(caught).toBeInstanceOf(Error);
    expect(isCommitError(caught)).toBe(false);
    expect(fixes).toBe(0);
  });

  it('bare `failed to push some refs` alone never selects commit-fix (job requeues)', async () => {
    const { caught, fixes } = await runPushFailure(
      'flw_t19_bare',
      "error: failed to push some refs to 'https://gitlab.example/g/p.git'"
    );
    expect(caught).toBeInstanceOf(Error);
    expect(isCommitError(caught)).toBe(false);
    expect(fixes).toBe(0);
  });
});
