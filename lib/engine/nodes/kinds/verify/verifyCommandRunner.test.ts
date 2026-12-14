/**
 * T15 — VerifyCommandRunner stale-output integrity: `$DEVFLOW_OUTPUT` is
 * removed inside the sandbox BEFORE every attempt, so a post-fix attempt
 * that writes no report can never `cat` the previous attempt's report and
 * fabricate a pass; a failed clear refuses to run at all.
 */
import { describe, expect, it, vi } from 'vitest';

import type { NodeRow } from '../../../../db/rows';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { SandboxManager } from '../../../runtime/sandboxes/sandboxManager';
import type { ExecResult } from '../../../runtime/sandboxes/types/sandboxTypes';
import type { VerifyDef } from '../../schemas/declarativeSchemas';
import { VERIFY_OUTPUT_PATH } from './constants/verifyVocabulary';

await import('../../registry');
const { VerifyCommandRunner } = await import('./verifyCommandRunner');

const ctx = { flow: { id: 'flow-1', mrBranch: null } } as unknown as FlowCtx;
const node = { id: 'node-1', attemptId: null } as unknown as NodeRow;
const cfg = { verify_command: 'npm run test:e2e', output_schema: null } as unknown as VerifyDef;

const execResult = (overrides: Partial<ExecResult> = {}): ExecResult => ({
  exitCode: 0,
  stdout: '',
  stderr: '',
  timedOut: false,
  durationMs: 2,
  ...overrides,
});

const makeRunner = (execInNode: ReturnType<typeof vi.fn>) => {
  const support = { emit: vi.fn().mockResolvedValue(undefined) } as unknown as NodeSupport;
  const sandboxes = { execInNode } as unknown as SandboxManager;
  return new VerifyCommandRunner(support, sandboxes, 'verify_1', 'Verify');
};

const execCommandsOf = (execInNode: ReturnType<typeof vi.fn>): string[][] =>
  execInNode.mock.calls.map(([args]) => (args as { command: string[] }).command);

describe('VerifyCommandRunner — stale $DEVFLOW_OUTPUT (T15)', () => {
  it('removes $DEVFLOW_OUTPUT before the attempt, then runs the verify command, then cats the report', async () => {
    const execInNode = vi
      .fn()
      .mockResolvedValueOnce(execResult()) // rm -f
      .mockResolvedValueOnce(execResult()) // the verify command
      .mockResolvedValueOnce(execResult({ stdout: '' })); // cat — nothing written this attempt
    const runner = makeRunner(execInNode);

    const attempt = await runner.execute({ ctx, node, cfg, rawInput: {}, deadlineAt: Date.now() + 60_000 });

    expect(execCommandsOf(execInNode)).toEqual([
      ['rm', '-f', VERIFY_OUTPUT_PATH],
      ['sh', '-lc', 'npm run test:e2e'],
      ['cat', VERIFY_OUTPUT_PATH],
    ]);
    // no report written this attempt → empty report, NOT a stale pass payload
    expect(attempt.passed).toBe(true);
    expect(attempt.report).toEqual({});
  });

  it('refuses to run the attempt when the stale-report clear fails — the verify command never executes', async () => {
    const execInNode = vi.fn().mockResolvedValueOnce(execResult({ exitCode: 1, stderr: 'rm: permission denied' }));
    const runner = makeRunner(execInNode);

    await expect(
      runner.execute({ ctx, node, cfg, rawInput: {}, deadlineAt: Date.now() + 60_000 })
    ).rejects.toThrow(/could not clear the stale verify report/);

    expect(execInNode).toHaveBeenCalledTimes(1);
    expect(execCommandsOf(execInNode)).toEqual([['rm', '-f', VERIFY_OUTPUT_PATH]]);
  });

  it('a failed verify command never cats the report (no stale read on the failure path)', async () => {
    const execInNode = vi
      .fn()
      .mockResolvedValueOnce(execResult()) // rm -f
      .mockResolvedValueOnce(execResult({ exitCode: 1, stderr: 'AssertionError: boom' }));
    const runner = makeRunner(execInNode);

    const attempt = await runner.execute({ ctx, node, cfg, rawInput: {}, deadlineAt: Date.now() + 60_000 });

    expect(attempt.passed).toBe(false);
    expect(attempt.diagnostic).toContain('AssertionError: boom');
    expect(execCommandsOf(execInNode)).toEqual([
      ['rm', '-f', VERIFY_OUTPUT_PATH],
      ['sh', '-lc', 'npm run test:e2e'],
    ]);
  });
});
