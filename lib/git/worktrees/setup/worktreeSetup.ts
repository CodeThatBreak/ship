import 'server-only';

import fs from 'fs';
import os from 'os';
import path from 'path';
import { depPolicies } from '../../depPolicy/depPolicyResolver';
import { COMMON_CACHE_DIRS, DEFAULT_SYNC_GLOBS } from '../../depPolicy/constants/index';
import { worktrees } from '../worktrees';
import { containsPath, samePath } from '../utils/worktreePaths';
import { CacheCopyStep } from './step/cacheCopy';
import { ConfigSyncStep } from './step/configSync';
import { DepPolicyStep } from './step/depPolicy';
import { SetupCommandStep } from './step/setupCommand';
import { SharedDirsStep } from './step/sharedDirs';
import { normalizeSharedDirSpec } from './step/sharedDirs/utils/sharedDirSpec';
import type { SetupStep } from './step/setupStep';
import type {
  SetupContext,
  WorktreeSetupInput,
  WorktreeSetupProbeInput,
  WorktreeSetupProbeResult,
  WorktreeSetupResult,
} from './types/index';
import { message } from './utils/message';

/**
 * The worktree setup executor — PURE layer (no db/engine imports; plain
 * inputs/outputs). The engine's worktree manager resolves the policy and
 * passes it here; progress flows back via the `onEvent` callback.
 *
 * Ordered pipeline (every step time-bounded, every failure non-fatal):
 *  1. symlink per-repo `shared_dirs` (BEFORE setup)
 *  2. copy (never symlink) untracked-config globs from the hub
 *  3. warm-cache copy (best-effort)
 *  4. the dep strategy
 *  5. the per-repo `setup_command`
 *
 * The agent's run prompt gets one line on failure and can self-repair.
 */
export class WorktreeSetup {
  async run(input: WorktreeSetupInput): Promise<WorktreeSetupResult> {
    const actions: string[] = [];
    const emit = input.onEvent ?? (() => {});
    const hub = path.resolve(input.hubPath);
    const wt = path.resolve(input.worktreePath);

    // guards: the copy surface is hub → worktree, never across/nested trees
    if (!fs.existsSync(hub)) return WorktreeSetup.fail(actions, `hub does not exist: ${hub}`);
    if (!fs.existsSync(wt)) return WorktreeSetup.fail(actions, `worktree does not exist: ${wt}`);
    if (samePath(hub, wt)) return WorktreeSetup.fail(actions, 'worktree path equals the hub path');
    if (containsPath(wt, hub) || containsPath(hub, wt)) {
      return WorktreeSetup.fail(actions, 'hub and worktree must live in separate trees');
    }
    const ctx: SetupContext = { hub, wt, emit, signal: input.signal };

    let steps: SetupStep[];
    try {
      steps = [
        new SharedDirsStep(ctx, this.sharedDirSpecs(hub, input.sharedDirs)),
        new ConfigSyncStep(ctx, input.syncGlobs ?? DEFAULT_SYNC_GLOBS),
        new CacheCopyStep(ctx, input.cacheDirs ?? COMMON_CACHE_DIRS),
        new DepPolicyStep(ctx, input.policy),
      ];
      const setupCommand = input.setupCommand?.trim();
      if (setupCommand) steps.push(new SetupCommandStep(ctx, setupCommand));
    } catch (e: unknown) {
      return WorktreeSetup.fail(actions, message(e));
    }

    for (const step of steps) {
      const stepStartedAt = Date.now();
      input.onStep?.({ kind: 'started', step: step.key });
      try {
        actions.push(...(await step.run()));
        input.onStep?.({ kind: 'finished', step: step.key, durationMs: Date.now() - stepStartedAt });
      } catch (e: unknown) {
        return WorktreeSetup.fail(actions, `${step.label} failed: ${message(e)}`);
      }
    }
    return { ok: true, actions };
  }

  /**
   * Probe the setup END-TO-END (the repo form's "Test setup" button): create a
   * real throwaway worktree, run the FULL setup pipeline in it, then remove
   * the worktree and its branch again. Unlike static checks this executes the
   * actual strategy — installs really run, copies/symlinks really happen — so
   * a green result proves the repo's worktree setup works before any flow
   * relies on it. Cleanup runs even on failure and its shortfalls are
   * surfaced, never swallowed; a leftover is picked up by the startup sweep
   * (the probe dir lives in the DevFlow workspace, flow-named entries excepted).
   */
  async probe(input: WorktreeSetupProbeInput): Promise<WorktreeSetupProbeResult> {
    const startedAt = Date.now();
    const hub = path.resolve(input.hubPath);
    const done = (r: Omit<WorktreeSetupProbeResult, 'durationMs'>): WorktreeSetupProbeResult => ({
      ...r,
      durationMs: Date.now() - startedAt,
    });

    if (!fs.existsSync(path.join(hub, '.git'))) {
      return done({ ok: false, error: `${hub} is not a git checkout (no .git)`, actions: [] });
    }
    if (input.signal?.aborted) {
      return done({ ok: false, error: 'probe cancelled before worktree creation', actions: [] });
    }
    const baseDir = input.baseDir ? path.resolve(input.baseDir) : null;
    if (!baseDir) return done({ ok: false, error: 'probe workspace dir is not configured', actions: [] });
    // the workspace root may not exist yet on a fresh install — create it (the
    // engine creates it on first flow; creating it here is sweep-compatible)
    fs.mkdirSync(baseDir, { recursive: true });

    const overrides = input.overrides ?? {};
    const policy = depPolicies.resolve({ hubPath: hub, overrides });
    const emit = input.onEvent ?? (() => {});
    const id = `setup-probe-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const dir = path.join(baseDir, id);
    const branch = `devflow/${id}`;
    const actions: string[] = [];

    let created = false;
    let setupError: string | undefined;
    try {
      emit(`creating throwaway worktree ${id} (branch ${branch})…`);
      await worktrees.createWorktree({
        repoPath: hub,
        dir,
        branch,
        base: input.base,
        addTimeoutMs: input.addTimeoutMs,
      });
      created = true;
      actions.push(`created throwaway worktree ${id} (branch ${branch})`);
      emit(actions[0]);
      const setup = await this.run({
        hubPath: hub,
        worktreePath: dir,
        policy,
        syncGlobs: depPolicies.resolveSyncGlobs(overrides),
        sharedDirs: depPolicies.parsePathList(overrides.sharedDirs),
        setupCommand: overrides.setupCommand ?? null,
        onEvent: emit,
        signal: input.signal,
      });
      actions.push(...setup.actions);
      if (!setup.ok) {
        setupError = setup.error ?? 'unknown setup failure';
        emit(`setup failed: ${setupError}`);
      }
    } catch (e: unknown) {
      setupError = created ? `setup threw: ${message(e)}` : `worktree create failed: ${message(e)}`;
      emit(setupError);
    }

    let cleanup: string | undefined;
    if (created) {
      emit('removing throwaway worktree…');
      try {
        const removal = await worktrees.removeWorktree({
          repoPath: hub,
          wtPath: dir,
          home: os.homedir(),
          force: true, // the probe is throwaway; setup output is the report, not the work product
          deleteBranch: true,
          // the probe branch is seconds old and only the setup ran in it —
          // nothing mergeable can live there, so the delete is forced
          forceBranchDelete: true,
        });
        if (!removal.dirGone) {
          cleanup = `worktree ${dir} could not be fully removed. The sweep picks it up later`;
        } else if (removal.branchDeleted === false) {
          cleanup = `branch ${branch} kept (${removal.branchKeptReason ?? 'unmerged'})`;
        }
        if (!cleanup) {
          emit('throwaway worktree removed');
        }
      } catch (e: unknown) {
        cleanup = `cleanup failed: ${message(e)}. The sweep picks up ${dir} later`;
      }
      if (cleanup) emit(cleanup);
    }

    return done({
      ok: !setupError,
      error: setupError,
      actions,
      worktree: created ? dir : undefined,
      branch,
      cleanup,
    });
  }

  private static fail(actions: string[], error: string): WorktreeSetupResult {
    return { ok: false, error, actions };
  }

  /** Denylist: dep trees must NEVER be symlinked into the hub's dep state. */
  private sharedDirSpecs(hub: string, sharedDirs?: string[]): string[] {
    const out: string[] = [];
    for (const raw of sharedDirs ?? []) {
      for (const spec of depPolicies.parsePathList(raw)) {
        normalizeSharedDirSpec(spec);
        if (/[*?]/.test(spec)) {
          out.push(...depPolicies.expandSyncPaths(hub, [spec]).map(p => normalizeSharedDirSpec(p)));
        } else {
          const rel = normalizeSharedDirSpec(spec);
          if (!fs.existsSync(path.join(hub, rel))) {
            throw new Error(`shared dir ${rel} does not exist in the hub`);
          }
          out.push(rel);
        }
      }
    }
    return out;
  }
}

/** Shared worktree-setup executor (stateless, plain module const). */
export const worktreeSetup = new WorktreeSetup();
