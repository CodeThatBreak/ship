import 'server-only';

import { NODE_KEYS } from '../../constants/nodeKeys';
import { NODE_STATUS } from '../../constants/nodeStatus';
import { NotFoundError, ValidationError } from '../../../errors';
import { TRIGGER_SOURCE } from '../../runtime/triggers/constants/triggerSources';
import { configLabels, configNumber } from '../../templates/nodeConfig';
import { MR_LABELS } from '../../constants/mrLabels';
import type { CommitError } from '../kinds/mergeRequest/mergeRequestExports';
import { JobQueue } from '../../runtime/jobs/jobQueue';
import { MrCreateHandler } from '../../runtime/jobs/mrCreateHandler';
import { JOB_KIND } from '../../runtime/jobs/constants/jobVocabulary';
import { mrCreateDedupKey } from '../../runtime/jobs/utils/jobDedupKeys';
import type { ChangeRequest } from '../../ports/gitHost';
import type { TriggerResult, TriggerSource } from '../../runtime/triggers/types/triggerGateway';
import type { ChainHost } from './types/chainHost';

/**
 * The SDLC builtin chain (pristine plan §2.2): the flow actions that drive the
 * builtin loop. The loop's sequencing itself is template data — the seeded
 * `tpl_sdlc_loop` graph expresses gate green → review → debounced resolve →
 * (re-entry) gate — so what remains here is:
 *
 *  - mrCreateSequence: the build's declared `afterApproval` AND `afterSuccess`
 *    effect (CR creation with the bounded commit-fix retry, then the template
 *    edges): approval-on dispatches it from the approval door, approval-off
 *    from the automatic publish — the same journaled sequence either way.
 *  - the Pipeline/Review/Resolve panel entries: run one stage, then advance
 *    the edges exactly like engine auto-starts do.
 *
 * Every status write is a declared transition through the authority (step 02):
 * `commitFix` (approved/done → running), `commitFixHandback` (running/awaiting
 * → approved-or-done — the target follows the payload's enqueue-time gate
 * snapshot; the old unconditional `finally` overwrite is gone: a genuinely
 * failed fix run stands failed), and the exhausted-commit-fix terminal the
 * handler picks (`mrHandback` approved → awaiting when the gate is on,
 * `mrFail` → failed when off). The manual stage/resolve claims (`manualStage`,
 * `manualResolve`) carry their from-sets in the transition table, not here.
 *
 * Gateless posture (build-standalone-flows.md D1 — the resolve plan's E-R1/R2
 * vocabulary): mrCreateSequence no longer throws on a template with no
 * pipeline gate node — the *useful* work proceeds (the flow-level MR is
 * created), the missing consumer is skipped (null gate/review keys, which the
 * reset already skips), and nothing throws. The gate is needed only for the
 * gate/review reset and the build → next edge advance — both null-skipping or
 * template-driven; a gateless flow stays `active` with its poller covering
 * the MR.
 */
export class SdlcChain {
  constructor(private readonly host: ChainHost) {}

  /**
   * The build `afterApproval` / `afterSuccess` effect implementation
   * (registered by `sdlcEffects`): create the flow-level CR with the bounded
   * commit-fix agent on push rejection. The build → next edges advance only
   * after creation lands. The enqueue payload carries the flow's approval
   * gate as a snapshot — the handler's exhausted-fix terminal and the
   * commit-fix handback target both read THAT, never the live graph.
   *
   * Gateless (build-standalone-flows.md D1): a template with no pipeline gate
   * node still gets its flow-level MR — the gate key rides null (the payload
   * schema is already nullable), `resetGateReview` skips null keys, and
   * `advanceFrom` walks the template's own edges (none in a gateless
   * template → the flow stays `active`, the poller covering the MR). The old
   * `no pipeline gate node` throw died inside the BgRunner as a nodeless
   * error event, left no `mr_create` job enqueued, and let the DoneHandler
   * revert the finished build to `failed` — a retry could never succeed.
   */
  async mrCreateSequence(flowId: string, buildKey: string): Promise<void> {
    this.host.bg(flowId, null, async () => {
      const gate = await this.host.gateKey(flowId);
      const reviewKey = await this.host.keyOfRole(flowId, NODE_KEYS.REVIEW);
      const cfg = await this.host.nodeConfigFor(flowId, buildKey);
      const maxAttempts = configNumber(cfg, 'max_commit_fix_attempts', 2);
      const mrLabels = configLabels(cfg, MR_LABELS.CONFIG_KEY);
      const approvalRequired = await this.host.requiresApproval(flowId, buildKey);
      const jobs = new JobQueue();
      const outcome = await this.dispatchJournaledMrCreate(
        flowId,
        buildKey,
        gate,
        reviewKey,
        maxAttempts,
        approvalRequired,
        mrLabels,
        jobs
      );
      if (outcome == null) return;
      await this.advanceAfterMrCreate(flowId, buildKey, gate);
    });
  }

  /**
   * The post-MR-create follow-on (T06): advance the build's edges, then
   * settle a gate the racing start-walk stageError just failed. Shared by
   * the inline dispatch above and the worker sweep's re-claim path
   * (`flowPoller`'s `mr_create` handler): a requeued MR creation that
   * later succeeds resumes the same edge walk + settle instead of
   * completing the job into a stranded downstream. The advance itself is
   * journaled (the `edge_advance` intent the MR persist transaction
   * enqueued, T06) — this call joins that live intent.
   */
  async advanceAfterMrCreate(flowId: string, buildKey: string, gate: string | null): Promise<void> {
    await this.host.advanceFrom(flowId, buildKey);
    // Settle a gate the racing start-walk stageError just failed (T05
    // fallout): the walk may claim the gate before this MR persisted, its
    // run dies on the missing MR, and its stageError lands after
    // create()'s resetGateReview already read the gate as running and
    // skipped it — leaving the gate failed with nobody to re-claim it.
    // The MR exists now, so a failed gate resets to pending and the
    // advance claims it for real. The stageError lands within a beat of
    // the doomed throw, so poll briefly: a healthy gate (claimed by the
    // advance above, polling its pipeline) simply burns the bound as a
    // no-op tail on this background sequence; a non-running gate exits
    // at once. From-set fenced throughout.
    if (gate) {
      const SETTLE_POLLS = 50;
      const SETTLE_POLL_MS = 10;
      for (let poll = 0; poll < SETTLE_POLLS; poll++) {
        const gateStatus = await this.host.nodeStatus(flowId, gate);
        if (gateStatus === NODE_STATUS.FAILED) {
          await this.host.setNodeStatus(flowId, gate, 'gateReset');
          await this.host.advanceFrom(flowId, buildKey);
          break;
        }
        if (gateStatus !== NODE_STATUS.RUNNING) break;
        await new Promise(resolve => setTimeout(resolve, SETTLE_POLL_MS));
      }
    }
  }

  /**
   * One flow-level MR creation journaled write-ahead. Returns null when a live
   * intent owns creation or a recorded failure hands the build back.
   * `gate` (and `reviewKey`) are null on a gateless template — the payload
   * schema is already nullable and the handler's reset skips null keys.
   */
  private async dispatchJournaledMrCreate(
    flowId: string,
    buildKey: string,
    gate: string | null,
    reviewKey: string | null,
    maxAttempts: number,
    approvalRequired: boolean,
    mrLabels: string[],
    jobs: JobQueue
  ): Promise<ChangeRequest | null> {
    // C4 (build-standalone-flows.md): the build's recorded input carries the
    // `branchName` the whole build ran on — the named-MR path's target
    // (`create` reuses the branch's open MR and upserts the named row). The
    // SDLC chain always records `branchName: null`, so the payload simply
    // omits the field there — byte-identical.
    const branchName = await this.recordedNamedBranch(flowId, buildKey);
    // `completion: 'handler'` — MrCreateHandler completes the job inside
    // `create`'s persist transaction (and on its CommitError terminal);
    // a path that never persists leaves the claim for lease-expiry reclaim,
    // exactly as the inline copy behaved. The envelope still heartbeats
    // while the (potentially minutes-long) commit-fix dispatch runs inline.
    const verdict = await jobs.dispatchInline({
      kind: JOB_KIND.MR_CREATE,
      flowId,
      dedupKey: mrCreateDedupKey(flowId),
      payload: {
        flowId,
        emitNodeKey: buildKey,
        gateKey: gate,
        reviewKey,
        maxCommitFixAttempts: maxAttempts,
        approvalRequired,
        // only a resolved non-empty name rides the payload — the SDLC path's
        // payload shape is untouched
        ...(branchName ? { branchName } : {}),
        ...(mrLabels.length ? { labels: mrLabels } : {}),
      },
      completion: 'handler',
      handler: job =>
        new MrCreateHandler(this.host, jobs, (t, attempt, error) =>
          this.runBuildCommitFix(t.flowId, t.buildKey, t.branch, attempt, t.maxAttempts, t.approvalRequired, error)
        ).handle(job),
    });
    if (verdict.outcome !== 'dispatched') return null;
    return verdict.result;
  }

  /**
   * The build node's recorded input blob's `branchName` (C4) — the named
   * branch fact a whole build ran on. Null when the node carries no blob or
   * the field is absent/non-string: only a non-empty string rides the
   * payload (the blob's own object-vs-string shape is already normalized by
   * the host's read).
   */
  private async recordedNamedBranch(flowId: string, buildKey: string): Promise<string | null> {
    const input = await this.host.nodeInput(flowId, buildKey);
    if (!input) return null;
    const branchName: unknown = input.branchName;
    if (typeof branchName !== 'string' || branchName.length === 0) return null;
    return branchName;
  }

  /**
   * One commit-fix attempt: run the build node's agent with the push-rejection
   * feedback so it fixes the code and re-pushes to the same branch. Public
   * since step 06 task 5 — the mr_create journal's re-claim path dispatches
   * it through `flowEngine.chain.runBuildCommitFix` (the poller's handler wiring).
   * `approvalRequired` is the enqueue-time gate snapshot the fix target
   * carries: it selects the handback's restored terminal (approved when the
   * gate is on, done when off).
   */
  async runBuildCommitFix(
    flowId: string,
    buildKey: string,
    branch: string | null,
    attempt: number,
    maxAttempts: number,
    approvalRequired: boolean,
    error: CommitError
  ): Promise<void> {
    await this.host.emitLifecycle(
      flowId,
      buildKey,
      `push rejected. Running a commit-fix agent on the build step (attempt ${attempt}/${maxAttempts})`,
      { nodeKey: buildKey }
    );
    // declared effect claim: approved/done → running (fresh attempt token)
    await this.host.claimNode(flowId, buildKey, 'commitFix');
    try {
      await this.host.runNode(flowId, buildKey, {
        plan: null,
        prompt: null,
        branchName: branch,
        model: null,
        feedback:
          `Pushing branch was rejected with the error below. Most likely a pre-push/pre-receive hook ` +
          `(type check, lint, or test gate). Fix the code so the checks pass, commit, and push again to the same branch.\n\n` +
          `${error.detail}`,
      });
    } catch (e: unknown) {
      // T14: a thrown fix run is never a successful handback. Fail the
      // node through the declared `stageError` transition (running →
      // failed; a no-op when the run already published a terminal) and
      // rethrow so the journal owns the retry — the old `finally`
      // handback restored approved/done from `running` and recorded the
      // failure as success.
      await this.host.setNodeStatus(flowId, buildKey, 'stageError');
      throw e;
    }
    // Hand back only after a published terminal: a resolved run that
    // left the node `running` published nothing, so it fails typed
    // (declared `stageError`) instead of being restored to success.
    const status = await this.host.nodeStatus(flowId, buildKey);
    if (status === NODE_STATUS.RUNNING) {
      await this.host.setNodeStatus(flowId, buildKey, 'stageError');
      throw new Error('the commit-fix run returned without publishing a terminal for the build node');
    }
    // declared hand-back so the bounded loop can re-claim. The restored
    // terminal follows the enqueue-time gate snapshot: approved (the gate-on
    // hold) or done (the gate-off success the automatic creation came from).
    // From-set fenced (running / awaiting_approval): a genuinely failed
    // fix run — or any terminal the run published outside those — is left
    // untouched; the old unconditional "back to approved" hid real
    // outcomes (step-02 risk item, covered by the characterization tests).
    await this.host.setNodeStatus(flowId, buildKey, 'commitFixHandback', {
      toStatus: approvalRequired ? NODE_STATUS.APPROVED : NODE_STATUS.DONE,
    });
  }

  /**
   * (Re)run the pipeline gate — from the Pipeline panel, poller, or webhook.
   * The claim (manualStage from-set + the chain in-flight guard in the same
   * conditional UPDATE) is the duplicate fence: the loser emits the typed
   * `skipped_duplicate_trigger` event and the caller's route answers 409 —
   * the old silent `chainBusy` return is gone (step 06). `branch` (H1, the
   * panel/API attach lever for a cold standalone flow, mirroring the resolve
   * action's C-R1) feeds the run input's `branchName` — poller, webhook and
   * chat callers pass none and resolve as before. `message` is optional
   * developer direction for the gate's automatic fix runs. An explicit
   * `nodeKey` selects and validates that flow's pipeline instance; omitting it
   * preserves the gate-key lookup used by poller/webhook/chat callers.
   */
  async triggerPipelineGate(
    flowId: string,
    pipelineId?: number,
    model?: string,
    source: TriggerSource = TRIGGER_SOURCE.UI,
    branch?: string,
    message?: string,
    nodeKey?: string
  ): Promise<TriggerResult> {
    if (nodeKey !== undefined) {
      const pipelineKeys = await this.host.keysOfType(flowId, NODE_KEYS.PIPELINE);
      if (!pipelineKeys.includes(nodeKey)) {
        throw new ValidationError(`"${nodeKey}" is not a pipeline node in flow "${flowId}"`);
      }
    }
    const gate = nodeKey === undefined ? await this.host.gateKey(flowId) : nodeKey;
    if (!gate) throw new Error('this flow template has no pipeline gate node');
    const result = await this.host.claimTrigger({
      flowId,
      nodeKey: gate,
      source,
      key: 'manualStage',
      chainKeys: await this.host.chainKeys(flowId),
    });
    if (!result.started) return result;
    this.host.bg(flowId, gate, async () => {
      await this.host.runNode(flowId, gate, {
        branchName: branch ?? null,
        pipelineId: pipelineId ?? null,
        message: message ?? null,
        model: model ?? null,
      });
      await this.host.postTerminal(flowId, gate);
    });
    return result;
  }

  /**
   * Manual resolve run (Run button / API): run the stage, then the edges.
   * The claim (manualResolve from-set + chain guard) covers both old guards
   * — the `nodeRunning` silent return and the `chainBusy` throw are gone
   * (step 06): a busy chain or an in-flight resolve loses the claim and
   * emits the skip event. `branch` (C-R1, the panel/API attach lever for a
   * cold standalone flow) feeds the run input's `branchName` — poller and
   * chat callers pass none and resolve as before.
   */
  async triggerResolve(
    flowId: string,
    model?: string,
    source: TriggerSource = TRIGGER_SOURCE.UI,
    branch?: string
  ): Promise<TriggerResult> {
    const resolveKey = await this.host.keyOfRole(flowId, NODE_KEYS.RESOLVE);
    if (!resolveKey) throw new NotFoundError('node', 'resolve');
    const result = await this.host.claimTrigger({
      flowId,
      nodeKey: resolveKey,
      source,
      key: 'manualResolve',
      chainKeys: await this.host.chainKeys(flowId),
    });
    if (!result.started) return result;
    this.host.bg(flowId, resolveKey, async () => {
      await this.host.runNode(flowId, resolveKey, {
        instructions: null,
        branchName: branch ?? null,
        model: model ?? null,
      });
      await this.host.postTerminal(flowId, resolveKey);
    });
    return result;
  }

  /**
   * Manual review run (Run button / API): run the stage, then the edges.
   * The claim (manualStage from-set + chain guard) replaces the `chainBusy`
   * throw (step 06) — a busy chain loses the claim and emits the skip event.
   * A template with no review node throws the typed `NotFoundError` (C3,
   * the triggerResolve shape — the bare `Error` was drift the domain rules
   * target). `branch` (C1, the panel/API attach lever for a standalone
   * review) feeds the run input's `branchName` — poller and chat callers
   * pass none and review as before.
   */
  async triggerReview(
    flowId: string,
    model?: string,
    source: TriggerSource = TRIGGER_SOURCE.UI,
    branch?: string
  ): Promise<TriggerResult> {
    const reviewKey = await this.host.keyOfRole(flowId, NODE_KEYS.REVIEW);
    if (!reviewKey) throw new NotFoundError('node', 'review');
    const result = await this.host.claimTrigger({
      flowId,
      nodeKey: reviewKey,
      source,
      key: 'manualStage',
      chainKeys: await this.host.chainKeys(flowId),
    });
    if (!result.started) return result;
    this.host.bg(flowId, reviewKey, async () => {
      await this.host.runNode(flowId, reviewKey, {
        instructions: null,
        branchName: branch ?? null,
        model: model ?? null,
      });
      await this.host.postTerminal(flowId, reviewKey);
    });
    return result;
  }
}
