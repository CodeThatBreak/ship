import 'server-only';

import type { Prisma } from '@prisma/client';
import { db } from '../../../../../db/app';
import { localGit } from '../../../../../git/local/localGit';
import { gitHostRegistry, gitRemoteContextFor, type ChangeRequest } from '../../../../ports/gitHost';
import { flowCtxHelper } from '../../../shared/runContext';
import type { FlowCtx } from '../../../shared/runContext/types/flowContext';
import { nodeSupport } from '@/lib/composition/container';
import { branchStore } from '../../build/branchStore';
import { CommitError } from '../errors';
import { PUSH_FAILURE_CLASSES, classifyPushFailure } from '../utils/classifyPushFailure';
import { NODE_STATUS } from '../../../../constants/nodeStatus';
import { BRANCH_STATUS, EVENT_KIND } from '../../../../constants/vocabulary';
import { isCommitError } from '../utils/isCommitError';

/**
 * Create (or reuse) the git-host change request (MR/PR) for a built branch,
 * then reset the pipeline + review nodes to pending. The target is either
 * the flow-level build branch or a named branch fact.
 *
 * This is an operation on the graph rather than a node itself — it sits
 * between build approval and the pipeline gate.
 */
export class MergeRequestService {
  /** Reset gate + review to pending once all branch MRs exist — skip `running`.
   *  The reset itself is the declared `gateReset` transition (from-set fenced:
   *  a running or already-pending node is never touched). */
  async resetGateReview(flowId: string, gateKey: string | null, reviewKey: string | null): Promise<void> {
    for (const key of [gateKey, reviewKey]) {
      if (!key) continue;
      const n = await nodeSupport.optionalNodeByKey(flowId, key);
      if (!n || n.status === NODE_STATUS.RUNNING || n.status === NODE_STATUS.PENDING) continue;
      await nodeSupport.applyTransition(flowId, key, 'gateReset');
    }
  }

  async create(
    ctx: FlowCtx,
    branchName?: string,
    opts: {
      emitNodeKey?: string;
      gateKey?: string | null;
      reviewKey?: string | null;
      /** labels applied at creation; merged with the host instance's defaults */
      labels?: string[];
      skipGateReviewReset?: boolean;
      /**
       * Completion hook (step 06 task 5, Invariant 7): runs in the SAME
       * transaction as the MR rows' persist (branch/flow update), so a crash
       * cannot leave a persisted MR with a still-claimed journal job. The
       * gate reset + lifecycle event stay OUTSIDE (transitions announce
       * outside transactions; no host I/O ever runs inside).
       */
      onPersist?: (tx: Prisma.TransactionClient) => Promise<void>;
    } = {}
  ): Promise<ChangeRequest> {
    const flow = ctx.flow;
    const gitBranch = branchName ? ((await branchStore.gitBranch(flow.id, branchName)) ?? branchName) : flow.mrBranch;
    if (!gitBranch) throw new Error('no build branch to create an MR from');

    // Local mode: the branch may exist only in the local checkout (the agent
    // commits locally; a restart may have killed the run before it pushed).
    if (flowCtxHelper.execMode(ctx) === 'local') {
      const lp = flowCtxHelper.localPath(ctx);
      if (lp) {
        await db.emitEvent(flow.id, null, EVENT_KIND.LIFECYCLE, `pushing branch ${gitBranch} to origin…`, {
          nodeKey: opts.emitNodeKey,
        });
        try {
          const how = await localGit.pushBranch(lp, gitBranch, flow.repoUrl ?? '', gitRemoteContextFor);
          await db.emitEvent(
            flow.id,
            null,
            EVENT_KIND.LIFECYCLE,
            `branch ${gitBranch} pushed (via ${how === 'https' ? 'token-authed HTTPS' : 'origin remote'})`,
            { nodeKey: opts.emitNodeKey }
          );
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : String(e);
          // classifyPushFailure's fixed order (denied → rebase → hook → infra,
          // T19): only hook/rebase rejections are repairable code state and
          // become CommitError (the bounded commit-fix loop in createWithFixes).
          const failureClass = classifyPushFailure(msg);
          if (failureClass === PUSH_FAILURE_CLASSES.HOOK || failureClass === PUSH_FAILURE_CLASSES.REBASE) {
            throw new CommitError(`push rejected for branch ${gitBranch}`, msg.slice(0, 2000));
          }
          // denied / infra (permission, network, auth, or the bare
          // `failed to push some refs` line): never a CommitError, so
          // no commit-fix turn runs and the build node is not handed back/failed
          // here. The plain error propagates — MrCreateHandler rethrows
          // non-CommitErrors and JobQueue.fail requeues the mr_create job with
          // backoff (terminal only past the job attempt cap).
          throw e instanceof Error ? e : new Error(msg);
        }
      }
    }

    const repoUrl = flow.repoUrl ?? '';
    const host = await gitHostRegistry.forRepo(repoUrl, flow.executionMode);
    const existing = await host.listChangeRequestsByBranch(repoUrl, gitBranch);
    let cr: ChangeRequest;
    const crTitle = branchName
      ? `${ctx.task.key}: ${ctx.task.summary} (${branchName})`
      : `${ctx.task.key}: ${ctx.task.summary}`;
    if (existing.length) {
      cr = existing[0];
    } else {
      cr = await host.createChangeRequest(repoUrl, {
        sourceBranch: gitBranch,
        targetBranch: ctx.repo?.defaultBranch ?? 'main',
        title: crTitle,
        description: `Implements ${ctx.task.externalUrl}\n\n${ctx.task.summary}${branchName ? `\n\nBranch: ${branchName}` : ''}`,
        ...(opts.labels?.length ? { labels: opts.labels } : {}),
      });
    }
    const project = await host.getProject(repoUrl);

    // The DB-write tail — the MR rows and the flows row' gitlabProjectId —
    // and the caller's completion hook land in ONE transaction (step 06 task
    // 5): a crash cannot split the MR's persistence from the journal job's
    // completion. The host I/O above stays outside.
    await db.transaction(async tx => {
      if (branchName) {
        // Multi-branch: update the branch row, not the flow row
        await branchStore.upsert(
          flow.id,
          branchName,
          {
            mrUrl: cr.webUrl,
            mrIid: cr.number,
            status: BRANCH_STATUS.APPROVED,
          },
          tx
        );
        // Ensure the host project id is set on the flow (needed by webhook/poller)
        await tx.flow.updateMany({
          where: { id: flow.id, gitlabProjectId: null },
          data: { gitlabProjectId: project.id, updatedAt: new Date() },
        });
      } else {
        await tx.flow.update({
          where: { id: flow.id },
          data: { mrUrl: cr.webUrl, mrIid: cr.number, gitlabProjectId: project.id, updatedAt: new Date() },
        });
      }
      await opts.onPersist?.(tx);
    });
    if (!opts.skipGateReviewReset) {
      await this.resetGateReview(flow.id, opts.gateKey ?? null, opts.reviewKey ?? null);
    }
    await db.emitEvent(
      flow.id,
      null,
      EVENT_KIND.LIFECYCLE,
      `Change request created: ${cr.webUrl}${branchName ? ` (${branchName})` : ''}`,
      { mrUrl: cr.webUrl, iid: cr.number, branchName: branchName ?? undefined, nodeKey: opts.emitNodeKey }
    );
    return cr;
  }

  /**
   * The service's own bounded retry (pristine plan §2.2): create the CR, and
   * when the push was rejected classified hook/rebase (pre-push/pre-receive
   * hooks, remote-ahead — repairable code state) hand the `CommitError` to
   * the provided fix callback and retry, up to `maxAttempts` fix callbacks.
   * Denied/infra failures throw as plain errors immediately — no fix callback
   * runs, so the journaled caller (MrCreateHandler/JobQueue) requeues the
   * `mr_create` job with backoff instead of failing the build. The caller
   * owns what "fix" means (the SDLC chain runs a commit-fix agent on the
   * build step); the service owns the bounded loop.
   */
  async createWithFixes(
    ctx: FlowCtx,
    branchName: string | undefined,
    opts: {
      maxAttempts: number;
      runFix: (attempt: number, error: CommitError) => Promise<void>;
      emitNodeKey?: string;
      gateKey?: string | null;
      reviewKey?: string | null;
      /** labels applied at creation (the enqueue-time config snapshot) */
      labels?: string[];
      skipGateReviewReset?: boolean;
      onPersist?: (tx: Prisma.TransactionClient) => Promise<void>;
    }
  ): Promise<ChangeRequest> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.create(ctx, branchName, {
          emitNodeKey: opts.emitNodeKey,
          gateKey: opts.gateKey,
          reviewKey: opts.reviewKey,
          labels: opts.labels,
          skipGateReviewReset: opts.skipGateReviewReset,
          onPersist: opts.onPersist,
        });
      } catch (e: unknown) {
        if (!isCommitError(e) || attempt >= opts.maxAttempts) throw e;
        await opts.runFix(attempt + 1, e);
      }
    }
  }
}
