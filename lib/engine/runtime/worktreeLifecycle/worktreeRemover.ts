import 'server-only';

import fs from 'fs';
import os from 'os';
import path from 'path';
import { db } from '../../../db/app';
import { EVENT_CODE } from '@/constants/eventCodes';
import { worktrees } from '../../../git/worktrees/worktrees';
import { containsPath, isDangerousWorktreeRemovalPath, samePath } from '../../../git/worktrees/utils/worktreePaths';
import { workspacePaths } from '../../../git/workspacePaths';
import type { RemovalTarget } from './types/removalTarget';
import { realpathOrResolve } from './utils/realpathOrResolve';

/**
 * WorktreeRemover — crash-safe removal of a flow's worktree dir.
 *
 * Invariants (durability — durable-but-unfinished, never durable-but-wrong):
 * - the removal record is persisted BEFORE any git runs; a crash resumes at
 *   the startup sweep (the sweeper replays `worktree_removals` rows).
 * - the safety gate runs first: only dirs inside the DevFlow workspace root
 *   are ever touched, and never the workspace root itself, the hub, or the
 *   user's home. Flow deletion journals the record first (the binding lives
 *   on the flow row) and runs the removal DETACHED after its rows die — the
 *   DELETE response never waits for git.
 * - on success the record is deleted and `flows.worktreeDir` / `worktreeBranch`
 *   are cleared only when the dir still names this worktree. A dir that is
 *   already gone counts as success (replays converge, records never linger).
 *
 * Must-never: never delete outside the workspace containment gate; never
 * treat a failed git removal as done while the dir survives (the record
 * survives so the sweep resumes); never remove the branch unless the caller
 * opted in (unmerged commits are the work product).
 */
export class WorktreeRemover {
  /**
   * Remove a flow's worktree (flow terminal state / flow deletion). No-op when
   * the flow has none. Public so future terminal-state hooks can call it.
   */
  async removeFlowWorktree(flowId: string, opts: { deleteBranch?: boolean; reason?: string } = {}): Promise<void> {
    const target = await this.journalFlowWorktreeRemoval(flowId, opts);
    if (!target) return;
    await this.removeWorktreeDir(target);
  }

  /**
   * The JOURNAL half of a removal, without any git (flow deletion): read the
   * flow's binding, pass the safety gate, persist the crash-safe record. The
   * caller runs the returned target in the background once its rows are gone
   * — the flow's worktree binding dies with the flow row, so the record must
   * exist before them. Null when the flow has no worktree or the gate refuses
   * (nothing recorded). A process death before the caller runs it is healed
   * by the startup sweep's replay.
   */
  async journalFlowWorktreeRemoval(
    flowId: string,
    opts: { deleteBranch?: boolean; reason?: string } = {}
  ): Promise<RemovalTarget | null> {
    const flow = await db.prisma.flow.findUnique({
      where: { id: flowId },
      select: { worktreeDir: true, worktreeBranch: true, mrBranch: true, repoId: true },
    });
    if (!flow?.worktreeDir) return null;
    const repo = flow.repoId ? await db.repoById(flow.repoId) : null;
    const target: RemovalTarget = {
      flowId,
      repoPath: repo?.localPath ?? null,
      wtPath: flow.worktreeDir,
      branch: flow.worktreeBranch ?? flow.mrBranch,
      deleteBranch: opts.deleteBranch ?? false,
      reason: opts.reason,
    };
    if (!this.gateAllows(target)) return null;
    const recordId = db.uid('wtrem_');
    await db.prisma.worktreeRemoval.createMany({
      data: [
        {
          id: recordId,
          flowId: target.flowId,
          repoPath: target.repoPath,
          path: target.wtPath,
          branch: target.branch,
          deleteBranch: target.deleteBranch ?? false,
          reason: target.reason ?? null,
          createdAt: new Date(),
        },
      ],
      skipDuplicates: true,
    });
    return { ...target, recordId };
  }

  /**
   * The EXECUTE half: remove one worktree dir with the full safety gate —
   * workspace containment, dangerous-path refusal, crash-safe record, git
   * removal (async fs fallback), then the flows.worktreeDir clear + record
   * cleanup on success.
   */
  async removeWorktreeDir(target: RemovalTarget): Promise<boolean> {
    if (!this.gateAllows(target)) return false;

    const recordId = target.recordId ?? db.uid('wtrem_');
    if (!target.recordId) {
      await db.prisma.worktreeRemoval.createMany({
        data: [
          {
            id: recordId,
            flowId: target.flowId,
            repoPath: target.repoPath,
            path: target.wtPath,
            branch: target.branch,
            deleteBranch: target.deleteBranch ?? false,
            reason: target.reason ?? null,
            createdAt: new Date(),
          },
        ],
        skipDuplicates: true,
      });
    }

    let done = false;
    const repoPath = target.repoPath;
    const hubUsable = !!repoPath && fs.existsSync(path.join(repoPath, '.git'));
    if (hubUsable && repoPath) {
      try {
        await worktrees.removeWorktree({
          repoPath,
          wtPath: target.wtPath,
          home: os.homedir(),
          force: true, // terminal-state cleanup; the work product lives on the pushed MR branch
          deleteBranch: target.deleteBranch,
        });
        done = true;
      } catch (e: unknown) {
        if (!fs.existsSync(target.wtPath)) {
          // the dir is what matters (the pure layer's own rule): a target that
          // is already gone — a replay after a crash between the git removal
          // and this record cleanup — converges instead of failing the
          // preflight on every sweep
          done = true;
        } else {
          // record survives — the next sweep resumes the interrupted removal
          console.warn(
            `worktree-lifecycle: removal of ${target.wtPath} deferred: ${e instanceof Error ? e.message : e}`
          );
        }
      }
    } else {
      // hub gone: the worktree can no longer talk to an object database — plain delete
      try {
        // async rm: a full checkout is a huge recursive delete — the sync form
        // would block the event loop for its entire duration
        await fs.promises.rm(target.wtPath, { recursive: true, force: true });
        done = true;
      } catch (e: unknown) {
        console.warn(
          `worktree-lifecycle: could not delete orphaned dir ${target.wtPath}: ${e instanceof Error ? e.message : e}`
        );
      }
    }

    if (done) {
      await db.prisma.worktreeRemoval.deleteMany({ where: { id: recordId } });
      if (target.flowId && (await db.prisma.flow.findUnique({ where: { id: target.flowId }, select: { id: true } }))) {
        // clear the pointer only when it still names this worktree (a restarted
        // flow may have moved on); compare symlink-tolerantly — git canonicalizes
        const stored =
          (
            await db.prisma.flow.findUnique({
              where: { id: target.flowId },
              select: { worktreeDir: true },
            })
          )?.worktreeDir ?? null;
        if (stored && samePath(stored, target.wtPath)) {
          await db.prisma.flow.update({
            where: { id: target.flowId },
            data: { worktreeDir: null, worktreeBranch: null, updatedAt: new Date() },
          });
        }
        const branchNote = target.branch ? ` (branch ${target.branch} kept)` : '';
        await db.emitEvent(
          target.flowId,
          null,
          'lifecycle',
          `worktree removed: ${target.wtPath}${branchNote}${target.reason ? `${target.reason}` : ''}`,
          undefined,
          undefined,
          { code: EVENT_CODE.WORKTREE_REMOVED }
        );
      }
    }
    return done;
  }

  /**
   * The safety gate, shared by journaling and execution: only dirs inside the
   * DevFlow workspace root are ever touched, and never the workspace root
   * itself, the hub, or the user's home. Refusal warns and records nothing.
   */
  private gateAllows(target: RemovalTarget): boolean {
    const wsDir = realpathOrResolve(workspacePaths.worktreesRoot());
    if (!containsPath(wsDir, target.wtPath) || samePath(wsDir, target.wtPath)) {
      console.warn(`worktree-lifecycle: refusing removal outside the workspace dir: ${target.wtPath}`);
      return false;
    }
    if (target.repoPath && isDangerousWorktreeRemovalPath(target.wtPath, target.repoPath, os.homedir())) {
      console.warn(`worktree-lifecycle: refusing dangerous removal path: ${target.wtPath}`);
      return false;
    }
    return true;
  }
}
