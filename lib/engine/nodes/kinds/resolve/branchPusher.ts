import 'server-only';

/**
 * `BranchPusher` — the resolve kind's engine push (§6A), extracted from
 * `ResolveFinisher` (engine §12 shrink-only; the design doc's "engine push +
 * repair turns" concern): pushes the MR branch via origin remote first,
 * token-authed HTTPS fallback, and on a repairable rejection (hook/rebase)
 * runs ONE bounded agent fix turn with the captured output, then ONE re-push.
 *
 * Failure handling is classified by `classifyPushFailure` and NEVER thrown:
 * denied (F-R7) and infra (F-R9) degrade — the agent's work is real, replies
 * post, the next cycle retries; `repair: false` (the pre-run flush, F-R10)
 * classifies + emits only and never spends a repair turn; an exhausted repair
 * (F-R6/R8) returns a `terminalReason` and the caller publishes a
 * work-preserving FAILED outcome.
 *
 * Must never: start a run of its own (only the bounded repair follow-up turn
 * on the existing session), mutate node status, retry a push more than
 * once per cycle (repair stays bounded, ≤ one fix turn per cycle), or
 * re-create a deleted `origin/<branch>` (F-R12: both plain pushes probe the
 * remote first and skip with an explicit event when the branch is gone).
 */
import { localGit } from '../../../../git/local/localGit';
import { gitRemoteContextFor } from '../../../ports/gitHost';
import type { AgentRunner } from '../../../harness/harnessExports';
import { EVENT_KIND } from '../../../constants/vocabulary';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../shared/nodeSupport';
import { PUSH_FAILURE_CLASSES, classifyPushFailure } from '../mergeRequest/utils/classifyPushFailure';
import { hookFixPrompt } from './constants/hookFix';
import { rebaseFixPrompt } from './constants/rebaseFix';
import { REMOTE_BRANCH_PROBE } from '../../../../git/local/types/index';
import {
  hookTerminalNote,
  pushDeferredNote,
  pushDeniedNote,
  pushFailedNote,
  rebaseTerminalNote,
  remoteBranchGoneNote,
  remoteBranchProbeFailedNote,
} from './utils/finishNotes';
import type { BranchPushParams, BranchPushResult } from './types/branchPush';

/** The resolve kind's engine push (§6A): classified push failures, one bounded repair turn, never a throw. */
export class BranchPusher {
  constructor(
    private readonly support: NodeSupport,
    private readonly runner: AgentRunner,
    private readonly ctxHelper: FlowContextHelper
  ) {}

  /**
   * Push the local branch to origin (§6A). Failures are classified, never
   * thrown: denied and infra degrade (the agent's work is real — replies
   * post, the next cycle retries), a repair that lands but still fails
   * re-pushing returns a `terminalReason` (F-R6/R8), and `repair: false`
   * (the pre-run flush, F-R10) classifies + emits only.
   */
  async pushLocalBranch(ctx: FlowCtx, p: BranchPushParams): Promise<BranchPushResult> {
    const mrBranch = p.mrBranch;
    if (!mrBranch) return { pushed: false, reason: null, terminalReason: null };
    const lp = this.ctxHelper.localPath(ctx);
    if (!lp) return { pushed: false, reason: null, terminalReason: null };
    // F-R12: the fetch-probe guards BOTH plain pushes (the first one and the
    // post-repair re-push) — a deleted origin/<branch> is never re-created
    const gone = await this.skipWhenRemoteBranchGone(ctx, p, mrBranch, lp);
    if (gone) return gone;
    await this.support.emit(ctx.flow.id, p.nodeId, EVENT_KIND.LOG, `pushing branch ${mrBranch} to origin…`);
    try {
      const how = await localGit.pushBranch(lp, mrBranch, p.repoUrl, gitRemoteContextFor);
      await this.support.emit(
        ctx.flow.id,
        p.nodeId,
        EVENT_KIND.LOG,
        `branch ${mrBranch} pushed (via ${how === 'https' ? 'token-authed HTTPS' : 'origin remote'})`
      );
      return { pushed: true, reason: null, terminalReason: null };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      const failureClass = classifyPushFailure(msg);
      if (failureClass === PUSH_FAILURE_CLASSES.DENIED) {
        // F-R7: the host says this account may not push — unfixable by the
        // agent, so NEVER a repair turn; degrade like infra with the
        // explicit permission event (the reply-only responder stance)
        const reason = pushDeniedNote(mrBranch);
        await this.support.emit(ctx.flow.id, p.nodeId, EVENT_KIND.ERROR, reason);
        return { pushed: false, reason, terminalReason: null };
      }
      if (failureClass === PUSH_FAILURE_CLASSES.INFRA || !p.repair) {
        // infra (F-R9): the network/VPN/credential-env degrade — replies still
        // post and the next debounce cycle retries the push (§6A).
        // Repairable classes with `repair: false` (the pre-run flush, F-R10):
        // classify + emit only — no repair turn, the run continues.
        const reason =
          failureClass === PUSH_FAILURE_CLASSES.INFRA
            ? pushFailedNote(mrBranch, msg)
            : pushDeferredNote(mrBranch, failureClass);
        await this.support.emit(
          ctx.flow.id,
          p.nodeId,
          failureClass === PUSH_FAILURE_CLASSES.INFRA ? EVENT_KIND.ERROR : EVENT_KIND.LOG,
          reason
        );
        return { pushed: false, reason, terminalReason: null };
      }
      // repairable classes (rebase | hook) with repair: the repo's gates or a
      // moved remote spoke — one bounded agent fix turn with the captured
      // output, then one re-push (createWithFixes precedent)
      await this.support.emit(
        ctx.flow.id,
        p.nodeId,
        EVENT_KIND.LOG,
        failureClass === PUSH_FAILURE_CLASSES.REBASE
          ? `push rejected for branch ${mrBranch}: the remote moved ahead. One agent rebase turn, then one re-push`
          : `push rejected for branch ${mrBranch} by a repo hook. One agent fix turn, then one re-push`
      );
      await this.runRepairTurn(ctx, p, failureClass, msg.slice(0, 2000));
      // F-R12: the re-push is probed the same way — a remote branch deleted
      // while the repair ran is a degrade, never a re-created ref
      const goneAfterRepair = await this.skipWhenRemoteBranchGone(ctx, p, mrBranch, lp);
      if (goneAfterRepair) return goneAfterRepair;
      try {
        const how = await localGit.pushBranch(lp, mrBranch, p.repoUrl, gitRemoteContextFor);
        await this.support.emit(
          ctx.flow.id,
          p.nodeId,
          EVENT_KIND.LOG,
          `branch ${mrBranch} pushed after the fix turn (via ${how === 'https' ? 'token-authed HTTPS' : 'origin remote'})`
        );
        return { pushed: true, reason: null, terminalReason: null };
      } catch (e2: unknown) {
        const msg2 = e2 instanceof Error ? e2.message : String(e2);
        const reClass = classifyPushFailure(msg2);
        if (reClass === PUSH_FAILURE_CLASSES.HOOK || reClass === PUSH_FAILURE_CLASSES.REBASE) {
          // F-R8 / F-R6: the repair did not land — the terminal copy rides the
          // outcome, never a throw (persistProgress + effects already ran)
          const terminalReason =
            reClass === PUSH_FAILURE_CLASSES.HOOK ? hookTerminalNote(mrBranch, msg2) : rebaseTerminalNote(mrBranch);
          return { pushed: false, reason: terminalReason, terminalReason };
        }
        if (reClass === PUSH_FAILURE_CLASSES.DENIED) {
          const reason = pushDeniedNote(mrBranch);
          await this.support.emit(ctx.flow.id, p.nodeId, EVENT_KIND.ERROR, reason);
          return { pushed: false, reason, terminalReason: null };
        }
        const reason = pushFailedNote(mrBranch, msg2);
        await this.support.emit(ctx.flow.id, p.nodeId, EVENT_KIND.ERROR, reason);
        return { pushed: false, reason, terminalReason: null };
      }
    }
  }

  /**
   * F-R12 (+T18): the fetch-probe guard for the plain pushes. A proven-missing
   * `origin/<branch>` skips the push with the explicit event and a degrade
   * (`pushed: false`, no terminal — replies post, threads stay open, the
   * ref the MR no longer tracks is never re-created). A FAILED probe fetch
   * (network/auth) proves nothing about the ref: classify as infra like an
   * infra push failure (ERROR event, degrade, next cycle retries) — never
   * the "branch is gone" report (T18).
   */
  private async skipWhenRemoteBranchGone(
    ctx: FlowCtx,
    p: BranchPushParams,
    mrBranch: string,
    lp: string
  ): Promise<BranchPushResult | null> {
    const probe = await localGit.probeRemoteBranch(lp, mrBranch, p.repoUrl, gitRemoteContextFor);
    if (probe.kind === REMOTE_BRANCH_PROBE.EXISTS) return null;
    if (probe.kind === REMOTE_BRANCH_PROBE.FETCH_FAILED) {
      const reason = remoteBranchProbeFailedNote(mrBranch, probe.detail);
      await this.support.emit(ctx.flow.id, p.nodeId, EVENT_KIND.ERROR, reason);
      return { pushed: false, reason, terminalReason: null };
    }
    const reason = remoteBranchGoneNote(mrBranch);
    await this.support.emit(ctx.flow.id, p.nodeId, EVENT_KIND.LOG, reason);
    return { pushed: false, reason, terminalReason: null };
  }

  /**
   * The ONE bounded repair turn shared by the hook-fix and rebase repairs
   * (identical run shape; only the prompt and the run label follow the class).
   */
  private async runRepairTurn(
    ctx: FlowCtx,
    p: BranchPushParams,
    failureClass: typeof PUSH_FAILURE_CLASSES.HOOK | typeof PUSH_FAILURE_CLASSES.REBASE,
    detail: string
  ): Promise<void> {
    const mrBranch = p.mrBranch;
    if (!mrBranch) return;
    const prompt =
      failureClass === PUSH_FAILURE_CLASSES.HOOK ? hookFixPrompt(detail, mrBranch) : rebaseFixPrompt(detail, mrBranch);
    const runLabel = `${p.label} ${failureClass} fix`;
    await this.runner.executeRun(
      ctx,
      p.nodeId,
      async () =>
        this.runner.startAgent(ctx, {
          prompt,
          mode: 'agent',
          name: `${runLabel} ${ctx.task.key}`,
          followUpOn: await this.support.lastAgentId(p.nodeId),
          cwd: p.worktree ?? undefined,
          model: p.model,
          settingSources: p.settingSources,
        }),
      runLabel
    );
  }
}
