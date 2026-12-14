import 'server-only';

import fs from 'fs';
import path from 'path';
import { db, type Repo } from '../../../db/app';
import { EVENT_CODE } from '@/constants/eventCodes';
import { worktrees } from '../../../git/worktrees/worktrees';
import { samePath } from '../../../git/worktrees/utils/worktreePaths';
import { workspacePaths } from '../../../git/workspacePaths';
import type { FlowCtx } from '../../nodes/shared/runContext/types/flowContext';
import type { RemovalTarget } from './types/removalTarget';
import type { WorktreeBinding } from './types/worktreeBinding';
import { moduleLogger } from '../../../logging/logger';

const logger = moduleLogger('worktree-lifecycle');
import { realpathOrResolve } from './utils/realpathOrResolve';
import { WorktreeActivity } from './worktreeActivity';
import { WorktreeDepSetup } from './worktreeDepSetup';
import { WorktreeRemover } from './worktreeRemover';
import { WorktreeSweeper } from './worktreeSweeper';

/**
 * WorktreeManager — the flow ↔ worktree binding facade (engine §1 runtime
 * services). Joins the pure worktree layer (lib/git/worktrees/worktrees.ts) to
 * db/config state: ensures the flow's worktree exists with the right branch
 * (`ensureFlowWorktree`), resolves the run cwd for agent runs with a
 * coalescing one-ensure-per-flow mutex (`ensureForRun`), and delegates
 * removal and the startup sweep to WorktreeRemover / WorktreeSweeper. All
 * git mechanics live in the pure class — this facade only binds state.
 *
 * Layout: each local-mode flow's worktree lives at
 * `workspaces/worktrees/<flowId>` — outside the repo tree (the developer's
 * checkout stays the hub: it owns the object database, refs and config, and
 * is never mutated unless the repo opts out with `use_worktrees = 0`, in
 * which case flows run in the checkout itself).
 *
 * Invariants:
 * - the `ensureInFlight` map is process-pinned state (decision Q9 — this
 *   instance is pinned via `../worktreeLifecycle.ts`): one in-flight ensure
 *   per flow, concurrent callers share the work. Per-module-graph copies
 *   would race the same worktree path. Durable truth (bindings, removal
 *   records) lives in Postgres. The mutex lives on {@link ensureFlowWorktree}
 *   itself — every caller (agent runs via `ensureForRun`, verify, script,
 *   build, resolve) coalesces; a verify run concurrent with an in-flight
 *   agent-run ensure joins it instead of racing the same worktree dir.
 * - non-null `dir` results and their checked-out branch are persisted on
 *   `flows.worktreeDir` / `flows.worktreeBranch` before returning.
 *
 * Must-never: never fall back to the registered checkout on creation failure
 * (agent runs mutating the developer's real checkout cross-contaminate
 * concurrent flows — the node fails loudly instead); never switch an existing
 * worktree's branch implicitly during `ensureForRun` (the tree's CURRENT
 * branch wins when one exists).
 */
export class WorktreeManager {
  /** One in-flight ensure per flow — concurrent callers share the work. */
  private ensureInFlight = new Map<string, Promise<WorktreeBinding>>();

  constructor(
    private readonly activity: WorktreeActivity = new WorktreeActivity(),
    private readonly depSetup: WorktreeDepSetup = new WorktreeDepSetup(activity),
    private readonly remover: WorktreeRemover = new WorktreeRemover(),
    private readonly sweeper: WorktreeSweeper = new WorktreeSweeper(remover)
  ) {}

  /** A flow's worktree dir: `workspaces/worktrees/<flowId>` (unique per flow; sweep-joinable). */
  private worktreeDirForFlow(flowId: string): string {
    return workspacePaths.worktreeDir(flowId);
  }

  // ── create / ensure ────────────────────────────────────────────────────────

  /**
   * Ensure the flow's worktree exists with `branch` checked out and return its
   * binding — `{ dir: null }` when worktrees don't apply (cloud mode). When the
   * repo disables worktrees (`repos.useWorktrees = 0`), local-mode runs bind
   * the registered checkout directly — the user opted out of parallel isolation.
   * Creation failure THROWS (fatal to the node): agent runs mutating the
   * developer's registered checkout cross-contaminated concurrent flows, so
   * the old hub fallback was removed — the node fails loudly with the reason
   * and can be retried once fixed. A fresh worktree runs the repo's
   * dependency-setup policy once (per flow, not per run); a setup failure
   * remains non-fatal, surfaced as `setupNote` for the agent's run prompt.
   * Non-null `dir` results are persisted on `flows.worktreeDir` before
   * returning.
   */
  async ensureFlowWorktree(
    ctx: FlowCtx,
    branch: string,
    opts: { nodeId?: string | null } = {}
  ): Promise<WorktreeBinding> {
    const flow = ctx.flow;
    if (flow.executionMode !== 'local') return { dir: null, setupNote: null };
    const hub = ctx.repo?.localPath ?? null;
    if (!hub) {
      throw new Error(
        'This flow runs in local mode but its repo has no local path configured. Set one on the Settings page.'
      );
    }

    if (!this.worktreesEnabled(ctx.repo)) {
      // repo opted out: run in the registered checkout itself. A worktree left
      // over from before the toggle flip is removed (branch kept) so the
      // binding, sweep and status badge all agree on "no worktree".
      if (flow.worktreeDir) {
        await this.removeFlowWorktree(flow.id, {
          reason: 'worktrees disabled for this repo',
        });
        flow.worktreeDir = null;
        flow.worktreeBranch = null;
      }
      const dir = realpathOrResolve(hub);
      // this path has no `worktree add`, so nothing else fabricates the flow's
      // branch — without it the run's own checkout has no ref to start from and
      // fails on an otherwise healthy repo
      await worktrees.ensureBranchExists(dir, branch, ctx.repo?.defaultBranch ?? 'main');
      const { data, meta } = await this.activity.lifecycle(flow.id, opts.nodeId, { branch, dir });
      await db.emitEvent(
        flow.id,
        opts.nodeId ?? null,
        'lifecycle',
        `running in the registered checkout (${dir}). Worktrees disabled`,
        data,
        undefined,
        { code: EVENT_CODE.WORKTREE_CHECKOUT, ...meta }
      );
      await this.activity.touchNode(flow.id, opts.nodeId);
      return { dir, setupNote: null };
    }

    // the coalescing mutex: ONE in-flight ensure per flow — a caller arriving
    // while another ensure runs joins it instead of racing the same worktree
    // dir (a verify run against a half-set-up worktree was the old failure)
    for (;;) {
      const inflight = this.ensureInFlight.get(flow.id);
      if (inflight) {
        const shared = await inflight.then(
          (binding: WorktreeBinding) => binding,
          () => undefined
        );
        await this.activity.touchNode(flow.id, opts.nodeId ?? null);
        // the shared ensure satisfies this caller when it persisted OUR
        // branch — each caller carries its own ctx.flow snapshot, so the
        // durable row decides, never the possibly-stale ctx
        if (shared?.dir != null) {
          const row = await db.prisma.flow.findUnique({
            where: { id: flow.id },
            select: { worktreeBranch: true },
          });
          if (row?.worktreeBranch === branch) return shared;
        }
        if (this.ensureInFlight.has(flow.id)) continue;
      }
      const ensure = this.runEnsure(ctx, hub, branch, opts).finally(() => {
        if (this.ensureInFlight.get(flow.id) === ensure) {
          this.ensureInFlight.delete(flow.id);
        }
      });
      this.ensureInFlight.set(flow.id, ensure);
      return await ensure;
    }
  }

  /**
   * The ensure body the mutex guards (the former `ensureFlowWorktree` body):
   * create/reuse the worktree at `branch`, persist the binding, and run the
   * deps policy — fresh worktrees always, reused ones only when the last
   * recorded pass failed or never finished (`WorktreeDepSetup.setupFlowWorktreeIfNeeded`).
   * Creation failure THROWS (fatal to the node — the loud-fail contract).
   */
  private async runEnsure(
    ctx: FlowCtx,
    hub: string,
    branch: string,
    opts: { nodeId?: string | null }
  ): Promise<WorktreeBinding> {
    const flow = ctx.flow;
    const dir = this.worktreeDirForFlow(flow.id);
    // visibility: the ensure can run for minutes on a first checkout — surface
    // it in the node's activity feed immediately instead of leaving the node
    // silent until the create/reuse outcome lands
    const { data, meta } = await this.activity.lifecycle(flow.id, opts.nodeId, { branch });
    await db.emitEvent(
      flow.id,
      opts.nodeId ?? null,
      'lifecycle',
      `setting up worktree (branch ${branch})…`,
      data,
      undefined,
      { code: EVENT_CODE.WORKTREE_SETUP_STARTED, ...meta }
    );
    await this.activity.touchNode(flow.id, opts.nodeId);
    try {
      const result = await worktrees.createWorktree({
        repoPath: hub,
        dir,
        branch,
        base: ctx.repo?.defaultBranch ?? 'main',
        addTimeoutMs: ctx.repo?.worktreeTimeoutMs ?? undefined,
      });
      // store the canonical (realpath) spelling — git canonicalizes worktree
      // paths itself (e.g. /var → /private/var on macOS), and sweep/removal
      // matching joins against `git worktree list` output
      const canonical = realpathOrResolve(dir);
      const worktreeBranch = result.headBranch;
      if (!flow.worktreeDir || !samePath(flow.worktreeDir, canonical) || flow.worktreeBranch !== worktreeBranch) {
        await db.prisma.flow.update({
          where: { id: flow.id },
          data: { worktreeDir: canonical, worktreeBranch, updatedAt: new Date() },
        });
        flow.worktreeDir = canonical;
        flow.worktreeBranch = worktreeBranch;
      }
      const ready = await this.activity.lifecycle(flow.id, opts.nodeId, {
        worktree: canonical,
        branch,
        base: result.base ?? undefined,
        reused: result.reused,
      });
      await db.emitEvent(
        flow.id,
        opts.nodeId ?? null,
        'lifecycle',
        result.reused
          ? `worktree reused at ${canonical} (branch ${result.headBranch})`
          : `worktree created at ${canonical} (branch ${branch} off ${result.base})`,
        ready.data,
        undefined,
        { code: EVENT_CODE.WORKTREE_READY, ...ready.meta }
      );
      await this.activity.touchNode(flow.id, opts.nodeId);
      // deps setup runs once per flow (the worktree persists build → fixes →
      // re-gates → resolve, including session resumes); a reuse re-runs it
      // only when the last recorded pass failed or never finished
      const setupNote = await this.depSetup.setupFlowWorktreeIfNeeded(ctx, {
        dir: canonical,
        hub,
        nodeId: opts.nodeId ?? null,
        reused: result.reused,
      });
      return { dir: canonical, setupNote };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      const failed = await this.activity.lifecycle(flow.id, opts.nodeId);
      await db.emitEvent(
        flow.id,
        opts.nodeId ?? null,
        'error',
        `worktree setup failed (${msg})`,
        failed.data,
        undefined,
        { code: EVENT_CODE.WORKTREE_SETUP_FAILED, ...failed.meta }
      );
      // fatal: agent runs must never fall back to the registered checkout —
      // they would mutate the developer's real checkout and cross-contaminate
      // concurrent flows. The node fails loudly; retry once fixed.
      throw new Error(`worktree setup failed: ${msg}. Fix the worktree configuration and retry the node`);
    }
  }

  // ── runner ensure (Option B) ────────────────────────────────────────────────

  /**
   * Runner-facing ensure (Option B): resolve the run cwd for an agent run.
   * Rules: an explicit pin always wins (returned untouched, no manager
   * involvement); read-only runs (mode=plan) get no worktree; an unpinned
   * mutating run is ensured into the flow's worktree with the tree's CURRENT
   * branch when one exists (never an implicit switch), else the flow's
   * canonical mr_branch, else the caller's default branch (the build naming
   * convention). setupNote is the once-per-flow deps-setup failure line — the
   * caller appends it to the run prompt so the agent can self-repair.
   * Creation failure throws (the run fails — no fallback to the hub).
   *
   * The coalescing mutex and its retry loop live on
   * {@link ensureFlowWorktree} — this method only resolves the branch and
   * maps the binding onto the runner's cwd contract.
   */
  async ensureForRun(
    ctx: FlowCtx,
    opts: {
      mode?: 'agent' | 'plan';
      cwd?: string; // the node's pin, when it passed one
      nodeId?: string | null;
      defaultBranch: string; // buildBranch(ctx) from the runner
    }
  ): Promise<{ cwd: string | undefined; setupNote: string | null }> {
    if (opts.cwd) return { cwd: opts.cwd, setupNote: null };
    if (opts.mode !== 'agent') return { cwd: undefined, setupNote: null };
    const desiredBranch = (await this.currentWorktreeBranch(ctx)) ?? ctx.flow.mrBranch ?? opts.defaultBranch;
    const binding = await this.ensureFlowWorktree(ctx, desiredBranch, { nodeId: opts.nodeId ?? null });
    return { cwd: binding.dir ?? undefined, setupNote: binding.setupNote };
  }

  /**
   * The head branch of the flow's existing worktree, or null when the flow
   * has none on disk. Listing failure → null (the ensure itself re-lists
   * strictly and fails non-fatally).
   */
  private async currentWorktreeBranch(ctx: FlowCtx): Promise<string | null> {
    const dir = ctx.flow.worktreeDir;
    if (!dir) return null;
    try {
      if (!fs.existsSync(path.join(dir, '.git'))) return null;
      return await worktrees.headBranch(dir);
    } catch {
      return null;
    }
  }

  // ── removal / sweep delegation ─────────────────────────────────────────────

  /** The repo's worktree opt-out (`repos.useWorktrees = 0`); on when unset. */
  private worktreesEnabled(repo: Repo | null | undefined): boolean {
    if (!repo) return true;
    return Boolean(repo.useWorktrees);
  }

  /**
   * Remove a flow's worktree (flow terminal state / flow deletion). No-op when
   * the flow has none. Public so future terminal-state hooks can call it.
   */
  async removeFlowWorktree(flowId: string, opts: { deleteBranch?: boolean; reason?: string } = {}): Promise<void> {
    await this.remover.removeFlowWorktree(flowId, opts);
  }

  /**
   * The JOURNAL half of a removal (flow deletion): persist the crash-safe
   * `worktree_removals` record WITHOUT running any git — the flow's binding
   * dies with its rows, so the record must exist before them. Null when the
   * flow has no worktree (or the safety gate refused — nothing recorded).
   */
  async journalFlowWorktreeRemoval(
    flowId: string,
    opts: { deleteBranch?: boolean; reason?: string } = {}
  ): Promise<RemovalTarget | null> {
    return this.remover.journalFlowWorktreeRemoval(flowId, opts);
  }

  /**
   * The detached EXECUTE half (flow deletion, post-commit): git deleting a
   * full checkout — node_modules, build artifacts — can take minutes, so the
   * caller answers first and the removal runs in the background. The journaled
   * records keep it crash-safe: a failure warns and leaves the record for the
   * startup sweep to replay. Fire-and-forget by contract.
   */
  runJournaledRemovals(targets: readonly RemovalTarget[]): void {
    for (const target of targets) {
      void this.remover.removeWorktreeDir(target).catch((e: unknown) => {
        logger.warn({ err: e, wtPath: target.wtPath }, 'deferred removal failed');
      });
    }
  }

  /**
   * One-time sweep at server start (runs from the poller's lazy start) —
   * see WorktreeSweeper for the full contract.
   */
  async sweepWorktrees(): Promise<void> {
    await this.sweeper.sweepWorktrees();
  }
}
