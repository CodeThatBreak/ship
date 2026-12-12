import 'server-only';

import { db } from '@/lib/db/app';
import { samePath } from '@/lib/git/worktrees/utils/worktreePaths';
import { worktrees } from '@/lib/git/worktrees/worktrees';
import { localGit } from '@/lib/git/local/localGit';
import { mapPool } from './utils/mapPool';
import type { FlowWorktreeRow, WorktreeStatusEntry } from './types/worktreeStatus';

/** Batched git worktree status probes for every active flow's worktree (dirtiness, branch drift) — concurrency-capped per repo batch. Read-only: probes and reports, never mutates git state or node status. */
export class WorktreeStatusService {
  /** Repo batches are cheap until their worktree list is read. */
  private static readonly REPO_CONCURRENCY = 8;
  /** Concurrent detailed git probes per repo batch. Large worktrees are I/O-bound;
   *  running eight status scans at once makes the whole sweep slower. */
  private static readonly GIT_CONCURRENCY = 2;

  /** Live metrics for the optional dirty/ahead/behind indicators. Branch identity
   *  comes from `flows.worktreeBranch`, not from this probe. */
  async statusesForActiveFlows(): Promise<Record<string, WorktreeStatusEntry>> {
    const flowRows = (
      await db.prisma.flow.findMany({
        where: { worktreeDir: { not: null } },
        select: { id: true, worktreeDir: true, worktreeBranch: true, mrBranch: true, repoId: true },
      })
    ).filter((f): f is typeof f & { worktreeDir: string } => f.worktreeDir != null);
    const byRepo = new Map<string, FlowWorktreeRow[]>();
    const noRepo: FlowWorktreeRow[] = [];
    for (const f of flowRows) {
      if (!f.repoId) {
        noRepo.push(f);
        continue;
      }
      const bucket = byRepo.get(f.repoId) ?? [];
      bucket.push(f as FlowWorktreeRow);
      byRepo.set(f.repoId, bucket);
    }

    const out: Record<string, WorktreeStatusEntry> = {};
    for (const f of noRepo) {
      out[f.id] = {
        path: f.worktreeDir,
        registered: false,
        reason: 'hub checkout missing or unregistered',
      };
    }

    await mapPool([...byRepo.entries()], WorktreeStatusService.REPO_CONCURRENCY, async ([repoId, flows]) => {
      const repo = await db.repoById(repoId);
      if (!repo?.localPath) {
        for (const f of flows) {
          out[f.id] = {
            path: f.worktreeDir,
            registered: false,
            reason: 'hub checkout missing or unregistered',
          };
        }
        return;
      }
      const localPath = repo.localPath;
      const baseBranch = repo.defaultBranch || 'main';
      let list;
      try {
        list = await worktrees.listWorktrees(localPath);
      } catch (e: unknown) {
        const reason = e instanceof Error ? e.message : String(e);
        for (const f of flows) {
          out[f.id] = { path: f.worktreeDir, registered: false, reason };
        }
        return;
      }

      await mapPool(flows, WorktreeStatusService.GIT_CONCURRENCY, async flow => {
        out[flow.id] = await this.detailedStatusForFlow(flow, localPath, baseBranch, list);
      });
    });

    return out;
  }

  private baseStatusForFlow(
    flow: FlowWorktreeRow,
    list: Awaited<ReturnType<typeof worktrees.listWorktrees>>
  ): WorktreeStatusEntry {
    const wt = list.find(w => samePath(w.path, flow.worktreeDir));
    if (!wt) {
      return {
        path: flow.worktreeDir,
        registered: false,
        reason: 'not a registered worktree of this repo',
      };
    }
    return {
      path: wt.path,
      registered: true,
      branch: flow.worktreeBranch,
      mrBranch: flow.mrBranch,
    };
  }

  private async detailedStatusForFlow(
    flow: FlowWorktreeRow,
    localPath: string,
    baseBranch: string,
    list: Awaited<ReturnType<typeof worktrees.listWorktrees>>
  ): Promise<WorktreeStatusEntry> {
    const base = this.baseStatusForFlow(flow, list);
    if (!base.registered) return base;
    const branch = base.branch;
    try {
      const [dirty, branchState] = await Promise.all([
        worktrees.isWorktreeDirty(base.path),
        branch
          ? localGit.localBranchState(localPath, branch, baseBranch, { includeDiff: false }).catch(() => null)
          : Promise.resolve(null),
      ]);
      return {
        ...base,
        dirty,
        ahead: branchState?.exists ? branchState.commitsAhead : 0,
        behind: branchState?.exists ? branchState.commitsBehind : 0,
        pushed: branchState?.exists ? branchState.pushed : false,
      };
    } catch (e: unknown) {
      return {
        path: flow.worktreeDir,
        registered: false,
        reason: e instanceof Error ? e.message : String(e),
      };
    }
  }
}
