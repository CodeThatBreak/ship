import 'server-only';

import { db, type Repo } from '../../../db/app';
import { EVENT_CODE } from '@/constants/eventCodes';
import { depPolicies } from '../../../git/depPolicy/depPolicyResolver';
import type { RepoDepOverrides } from '../../../git/depPolicy/types';
import { worktreeSetup } from '../../../git/worktrees/setup/worktreeSetup';
import type { FlowCtx } from '../../nodes/shared/runContext/types/flowContext';
import type { WorktreeActivity } from './worktreeActivity';

/**
 * WorktreeDepSetup — runs the repo's dependency-setup policy inside a freshly
 * created worktree (resolved by depPolicies, executed by worktreeSetup).
 *
 * Invariant: deps setup FAILS NON-FATALLY — the failure comes back as a
 * one-line `setupNote` (surfaced on the agent's run prompt so the agent can
 * self-repair), never as a thrown error and never as a skipped run. Deps
 * setup runs once per flow (the worktree persists build → fixes → re-gates →
 * resolve, including session resumes); reuse skips it.
 *
 * Must-never: never throw out of the setup run (the executor reports failures
 * as results — a throw here is a bug in that contract); never make a setup
 * failure fatal to the node.
 */
export class WorktreeDepSetup {
  constructor(private readonly activity: WorktreeActivity) {}

  /**
   * Run the repo's dependency-setup policy in a freshly created worktree.
   * Emits a lifecycle event like any other step ("setting up worktree deps…"),
   * is time-bounded by the policy, and FAILS NON-FATALLY: the returned note
   * ("worktree deps setup failed: <err>") goes on the agent's run prompt so
   * the agent can self-repair by running the repo's setup itself.
   */
  async setupFlowWorktree(
    ctx: FlowCtx,
    target: { dir: string; hub: string; nodeId: string | null }
  ): Promise<string | null> {    const overrides = this.depOverrides(ctx.repo);
    const policy = depPolicies.resolve({
      hubPath: target.hub,
      overrides,
    });
    const started = await this.activity.lifecycle(ctx.flow.id, target.nodeId, {
      policy: policy.source,
      strategy: policy.strategy,
    });
    await db.emitEvent(
      ctx.flow.id,
      target.nodeId,
      'lifecycle',
      `setting up worktree deps (${policy.source})…`,
      started.data,
      undefined,
      { code: EVENT_CODE.WORKTREE_DEPS_STARTED, ...started.meta }
    );
    await this.activity.touchNode(ctx.flow.id, target.nodeId);
    const note = (err: string) => `worktree deps setup failed: ${err}`;
    try {
      const result = await worktreeSetup.run({
        hubPath: target.hub,
        worktreePath: target.dir,
        policy,
        syncGlobs: depPolicies.resolveSyncGlobs(overrides),
        sharedDirs: depPolicies.parsePathList(overrides.sharedDirs),
        setupCommand: overrides.setupCommand ?? null,
        onEvent: async message => {
          const log = await this.activity.lifecycle(ctx.flow.id, target.nodeId);
          // free-form setup logs — no code (the steps' state rides the
          // `deps_step_*` codes below, never parsed out of these)
          await db.emitEvent(ctx.flow.id, target.nodeId, 'log', message, log.data, undefined, log.meta);
          await this.activity.touchNode(ctx.flow.id, target.nodeId);
        },
        // the pipeline's step lifecycle → coded events (`data.step` carries
        // the closed SetupStepKey; the UI tracks "which step is running")
        onStep: async event => {
          const step = await this.activity.lifecycle(ctx.flow.id, target.nodeId, {
            step: event.step,
            ...(event.kind === 'finished' ? { durationMs: event.durationMs } : {}),
          });
          await db.emitEvent(
            ctx.flow.id,
            target.nodeId,
            'lifecycle',
            event.kind === 'started' ? `worktree deps step started: ${event.step}` : `worktree deps step finished: ${event.step}`,
            step.data,
            undefined,
            {
              code: event.kind === 'started' ? EVENT_CODE.WORKTREE_DEPS_STEP_STARTED : EVENT_CODE.WORKTREE_DEPS_STEP_FINISHED,
              ...step.meta,
            }
          );
        },
      });
      const message = result.ok
        ? `worktree deps ready${result.actions.length ? `: ${result.actions.join('; ')}` : ''}`
        : note(result.error ?? 'unknown error');
      const done = await this.activity.lifecycle(ctx.flow.id, target.nodeId, { actions: result.actions });
      await db.emitEvent(
        ctx.flow.id,
        target.nodeId,
        result.ok ? 'lifecycle' : 'error',
        message,
        done.data,
        undefined,
        {
          code: result.ok ? EVENT_CODE.WORKTREE_DEPS_READY : EVENT_CODE.WORKTREE_DEPS_FAILED,
          ...done.meta,
        }
      );
      await this.activity.touchNode(ctx.flow.id, target.nodeId);
      return result.ok ? null : message;
    } catch (e: unknown) {
      // the executor reports failures as results — a throw here is a bug
      const msg = e instanceof Error ? e.message : String(e);
      const failed = await this.activity.lifecycle(ctx.flow.id, target.nodeId);
      await db.emitEvent(ctx.flow.id, target.nodeId, 'error', note(msg), failed.data, undefined, {
        code: EVENT_CODE.WORKTREE_DEPS_FAILED,
        ...failed.meta,
      });
      return note(msg);
    }
  }

  /**
   * The ensure's deps-setup gate: a FRESH worktree always runs the policy
   * (once per flow, as always); a REUSED one runs it only when the flow's
   * last recorded pass failed or never finished — a worktree reused mid-way
   * through a crashed setup would otherwise bind-mount an incomplete
   * `/workspace` forever (the agent's self-repair note rides the run prompt
   * only when an agent happens to run, so the verify sandbox could never
   * recover on its own).
   */
  async setupFlowWorktreeIfNeeded(
    ctx: FlowCtx,
    target: { dir: string; hub: string; nodeId: string | null; reused: boolean }
  ): Promise<string | null> {
    if (!target.reused || (await this.lastDepsPassFailed(ctx.flow.id))) {
      return this.setupFlowWorktree(ctx, target);
    }
    return null;
  }

  /**
   * Whether the flow's last recorded dep-setup pass failed, or is a start
   * without a landed outcome (a process died mid-setup — the outcome events
   * `deps_ready`/`deps_failed` are the terminal pair). No recorded pass (the
   * ensure predates the code vocabulary) counts as healthy: the reuse keeps
   * the skip rather than re-running on unknown history.
   */
  private async lastDepsPassFailed(flowId: string): Promise<boolean> {
    const last = await db.prisma.event.findFirst({
      where: {
        flowId,
        code: {
          in: [EVENT_CODE.WORKTREE_DEPS_STARTED, EVENT_CODE.WORKTREE_DEPS_READY, EVENT_CODE.WORKTREE_DEPS_FAILED],
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { code: true },
    });
    return last?.code === EVENT_CODE.WORKTREE_DEPS_FAILED || last?.code === EVENT_CODE.WORKTREE_DEPS_STARTED;
  }

  /** The repo row's policy overrides, normalized for the pure dep-policy layer. */
  depOverrides(repo: Repo | null | undefined): RepoDepOverrides {
    if (!repo) return {};
    return {
      installCommand: repo.installCommand,
      skipInstall: Boolean(repo.skipInstall),
      setupCommand: repo.setupCommand,
      syncPaths: repo.syncPaths,
      sharedDirs: repo.sharedDirs,
    };
  }
}
