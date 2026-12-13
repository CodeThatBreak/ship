import 'server-only';

import type { NodeRow } from '../../../../db/rows';
import { PIPELINE_WATCH_MODE_LABEL } from '@/modules/pipelineConfig/constants/pipelineConfig';
import { NODE_RUN_STATUS } from '@/constants/flow';
import { EVENT_KIND, PIPELINE_STATUS } from '../../../constants/vocabulary';
import { NODE_STATUS } from '../../../constants/nodeStatus';
import { gitHostRegistry, type GitHostResolver, type HostJob, type Pipeline } from '../../../ports/gitHost';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { RunOutcome } from '../../shared/types/runOutcome';
import { configBool, configNumber } from '../../../templates/nodeConfig';
import { fetchHeadPipeline, invalidateWatchedIdForHead, shouldDeferPipelineTrigger } from './pipelineHead';
import { mrTargetResolver } from '../../shared/mrTargetResolver';
import {
  FIX_PIPELINE_GRACE_MS,
  MAX_FIX_ATTEMPTS_DEFAULT,
  MAX_MANUAL_PLAYS,
  POLL_MS_DEFAULT,
  WAIT_TIMEOUT_MS_DEFAULT,
} from './constants/waiting';
import { GateProgressSchema, type PipelineOutput } from './schema';
import { mrStateRelease } from './utils/mrStateRelease';
import { emitFixHeadNotMoved } from './utils/fixPushVisibility';
import { watchTerminal } from './utils/watchTerminal';
import type { GateProgress } from './types/gateProgress';
import type { GateWaitArgs, GateWaitTiming } from './types/gateWait';
import { RunSupersededError } from '../../../errors/runSupersededError';
import type { GateFixRunner } from './gateFixRunner';
import type { GateProgressStore } from './gateProgressStore';
import { GateRecoveryBoundReachedError } from './gateRecoveryBoundReachedError';


/**
 * GateWaitLoop — the CI gate's resumable polling loop (step 05 decomposition
 * of `pipelineNode`). Wait for the MR's head pipeline to go green; drive
 * manual/blocked pipelines forward; run bounded fix agents on failures. The
 * loop state is the DURABLE {@link GateProgress} (persisted through
 * `GateProgressStore` on every change) — a restart re-enters this loop from
 * the snapshot instead of discarding the wait.
 *
 * Robustness rules: every cycle re-reads the MR's *head* pipeline (a push or
 * retry supersedes the watched id — the gate follows the head instead of
 * flapping); a `manual`/`blocked` pipeline is driven forward by playing its
 * manual jobs via the API (bounded); an already-green head finishes
 * immediately (a retry after a timeout self-heals); the deadline is part of
 * the durable progress — a resume keeps the original window.
 *
 * Watch Mode (`max_fix_attempts: 0`, pipeline-external-watch.md §E): a zero
 * budget is a stance, not an exhaustion — every terminal publishes `done`
 * (the honest pipeline status rides the output blob with `watchOnly: true`)
 * and the chain advances through the existing `afterSuccess` effect; no fix
 * run ever starts ({@link GateFixRunner} and the fixedIds/grace machinery
 * stay disengaged). A budget ≥ 1 keeps the blocking exhaustion terminal.
 *
 * MR state (pipeline-external-watch.md §G4, symmetric with resolve's
 * delivered F-R13/R14 gate): the head lookup carries the CR's `state`
 * ({@link classifyHeadPipeline}) — a merged/closed MR releases the gate as a
 * terminal `done` with the last-seen status + `mrState` output, checked
 * BEFORE the supersede/fix/auto-trigger machinery ({@link mrStateRelease}) —
 * never engine-triggered, never deadlined; the MR state wins (trade-off #4).
 */
export class GateWaitLoop {
  constructor(
    private readonly support: NodeSupport,
    private readonly gitHosts: GitHostResolver = gitHostRegistry,
    private readonly fixRunner: GateFixRunner,
    private readonly progressStore: GateProgressStore,
    /** test seam: milliseconds-scale poll/timeout for the loop's drives */
    private readonly timing: GateWaitTiming = {}
  ) {}

  /**
   * Poll the gate to a terminal outcome; every state change persists through
   * the progress store before the loop continues — a crash between polls
   * loses at most the current poll's observation, never the budget.
   */
  async run(args: GateWaitArgs): Promise<RunOutcome> {
    const { ctx, node, input, config, label, progress, finish } = args;
    const pollMs = this.timing.pollMs ?? configNumber(config, 'poll_interval_sec', POLL_MS_DEFAULT / 1000) * 1000;
    const timeoutMin =
      this.timing.timeoutMin ?? configNumber(config, 'gate_timeout_min', WAIT_TIMEOUT_MS_DEFAULT / 60_000);
    const maxFixAttempts = configNumber(config, 'max_fix_attempts', MAX_FIX_ATTEMPTS_DEFAULT);
    const watchMode = maxFixAttempts === 0; // watch mode (pipeline-external-watch.md §E): budget 0 = record and continue
    const { mrIid, mrBranch } = await this.resolveMr(ctx, input.branchName);

    // Episode identity (T16): the progress belongs to the gate episode that
    // claimed this node (`node.attemptId`, the same token the supersede check
    // below fences on). A snapshot stamped with a DIFFERENT attempt is a
    // previous episode's leftover (e.g. a crash after a retry's claim but
    // before its first persist) — reset it wholesale so the new episode never
    // inherits an expired deadline or a spent budget. A legacy unstamped
    // snapshot (pre-T16 blob) is adopted by the current episode.
    const episodeId = node.attemptId ?? null;
    let progressDirty = false;
    if (progress.attemptId != null && progress.attemptId !== episodeId) {
      Object.assign(progress, GateWaitLoop.fresh());
      progressDirty = true;
    }
    if (progress.attemptId !== episodeId) {
      progress.attemptId = episodeId;
      progressDirty = true;
    }

    // the deadline belongs to the durable progress: a fresh run arms it once;
    // a resume keeps the original window (and an expired one times out below)
    if (progress.deadlineAt == null) {
      progress.deadlineAt = Date.now() + timeoutMin * 60_000;
      progressDirty = true;
    }
    if (progressDirty) await this.persist(ctx, node, progress);

    // Terminal wrapper (T16): once the fenced outcome has published, clear
    // the durable progress so a later recovery/retry can never resume this
    // finished episode. Clearing AFTER publish is safe — a crash in between
    // leaves a terminal node (never recovered) whose stale snapshot the next
    // episode's identity check resets anyway.
    const finishTerminal = async (outcome: RunOutcome): Promise<RunOutcome> => {
      const published = await finish(outcome);
      await this.persist(ctx, node, GateWaitLoop.fresh());
      return published;
    };

    let headLookupWarned = false;
    const hostWarned = new Set<string>();
    let polls = 0;

    for (;;) {
      // recovery bound (T16): a bounded drive stops here instead of waiting
      // out the whole gate deadline inside the reconciler pass
      polls++;
      if (args.maxPolls != null && polls > args.maxPolls) throw new GateRecoveryBoundReachedError();
      // user cancelled / retry started while we were waiting — stop quietly.
      // T05: a status check alone cannot see a cancel+retry (the successor
      // is ALSO `running`), so compare the attempt token captured at run
      // start (the node snapshot this loop was handed) — a mismatch is a
      // superseded run and throws the typed error BgRunner swallows.
      const statusNow = await this.support.nodeStatus(node.id);
      // typed supersede (T16): BgRunner/StageRunner swallow
      // RunSupersededError quietly — a plain Error would emit a red error
      // and failFromRunning a node someone else already cancelled/retried
      if (statusNow !== NODE_STATUS.RUNNING) {
        throw new RunSupersededError(node.id, statusNow ?? 'unknown', node.attemptId ?? node.id);
      }
      if (node.attemptId != null && (await this.support.nodeAttemptId(node.id)) !== node.attemptId) {
        throw new RunSupersededError(node.id, statusNow, node.attemptId);
      }

      // Always re-read the MR head: a push, retry, or UI-started pipeline
      // supersedes the watched id — the head is the only status worth
      // reporting ({@link fetchHeadPipeline}: the classifier + its CR-state
      // carry live in `pipelineHead`).
      const headLookup = await fetchHeadPipeline(this.gitHosts, ctx.flow.repoUrl ?? '', ctx.flow.executionMode, mrIid);
      if (headLookup.kind === 'error' && !headLookupWarned) {
        headLookupWarned = true;
        await this.support.emitLifecycle(
          ctx.flow.id,
          node.id,
          'could not read the MR head pipeline from the git host. Retrying without triggering a new pipeline'
        );
      }
      if (headLookup.kind !== 'error') headLookupWarned = false;

      // G4 (pipeline-external-watch.md): the CR the head lookup already
      // fetched carries `state` — a merged/closed MR releases the gate as a
      // terminal `done` BEFORE the supersede/fix/auto-trigger machinery (a
      // merged MR is never engine-triggered, never deadlined); the output
      // carries the LAST-SEEN status, not the head pipeline ({@link mrStateRelease}).
      if (headLookup.kind !== 'error') {
        const release = mrStateRelease(
          headLookup.mrState,
          mrIid,
          progress.lastSeen,
          progress.fixes,
          watchMode,
          input.branchName
        );
        if (release) return await finishTerminal(release);
      }

      const head = headLookup.kind === 'ok' ? headLookup.pipe : null;
      if (invalidateWatchedIdForHead(headLookup, progress)) await this.persist(ctx, node, progress);
      const inFixGrace = progress.fixWaitStart != null && Date.now() - progress.fixWaitStart < FIX_PIPELINE_GRACE_MS;
      // Fix grace lifecycle (T16): the grace ends in exactly two ways — it
      // expires (the F9 event fires then, one-shot, because clearing follows
      // it immediately), or a NEW head pipeline lands (id not in fixedIds).
      // A head that is still one we already fixed does NOT end the grace:
      // the push simply has not become the head yet, and clearing here made
      // the next poll re-enter the fix branch for the same pipeline.
      if (progress.fixWaitStart != null && !inFixGrace) {
        await emitFixHeadNotMoved(this.support, ctx, node, progress, head); // F9 at grace end
        progress.fixWaitStart = null;
      } else if (head && progress.fixWaitStart != null && !progress.fixedIds.includes(head.id)) {
        progress.fixWaitStart = null;
      }
      let pipe: Pipeline | null;
      if (input.pipelineId != null) {
        // T16: an explicitly requested pipeline is the watched one — the MR
        // head (a newer push) does not replace it. Still subject to the
        // fixed/grace machinery below, so a requested failed pipeline gets
        // at most one fix like any other.
        pipe = await (
          await this.gitHosts.forRepo(ctx.flow.repoUrl ?? '', ctx.flow.executionMode)
        )
          .getPipeline(ctx.flow.repoUrl ?? '', input.pipelineId)
          .catch(() => null);
        if (pipe) progress.watchedId = pipe.id;
      } else {
        pipe = progress.watchedId
          ? await (
              await this.gitHosts.forRepo(ctx.flow.repoUrl ?? '', ctx.flow.executionMode)
            )
              .getPipeline(ctx.flow.repoUrl ?? '', progress.watchedId)
              .catch(() => null)
          : null;
        // switch to the head when it's newer/different — stops the watched id
        // from dragging the UI back to a stale/failed state
        if (head && (!pipe || head.id !== pipe.id)) {
          if (pipe && pipe.id !== head.id && !progress.fixedIds.includes(pipe.id)) {
            await this.support.emitLifecycle(
              ctx.flow.id,
              node.id,
              `pipeline #${pipe.id} superseded by head pipeline #${head.id}. Watching the head`
            );
          }
          pipe = head;
          progress.watchedId = head.id;
        }
      }
      // a pipeline we already fixed must not re-enter the fix loop — during the
      // post-fix grace window wait for the push's new head pipeline instead.
      // Outside grace the same holds while budget remains (never re-fix an
      // already-fixed pipeline, T16): drop it so the trigger branch below can
      // start a fresh pipeline. With the budget spent it stays, and the
      // failed branch publishes the exhaustion terminal.
      if (pipe != null && progress.fixedIds.includes(pipe.id)) {
        if (
          inFixGrace ||
          headLookup.kind === 'stale' ||
          (pipe.status === PIPELINE_STATUS.FAILED && progress.fixes < maxFixAttempts)
        ) {
          pipe = null;
          progress.watchedId = null;
        }
      }

      if (pipe) {
        progress.watchedId = pipe.id;
        progress.triggerAttempted = false;
        progress.fixWaitStart = null;
        const seen = `${pipe.id}:${pipe.status}`;
        if (seen !== progress.lastSeen) {
          progress.lastSeen = seen;
          await this.support.emit(ctx.flow.id, node.id, EVENT_KIND.PIPELINE, `pipeline #${pipe.id}: ${pipe.status}`, {
            status: pipe.status,
            id: pipe.id,
            branchName: input.branchName ?? undefined,
          });
          await this.persist(ctx, node, progress);
        }

        if (pipe.status === PIPELINE_STATUS.SUCCESS) {
          return await finishTerminal({
            status: NODE_RUN_STATUS.DONE,
            output: {
              pipelineId: pipe.id,
              status: pipe.status,
              fixes: progress.fixes,
              branchName: input.branchName ?? undefined,
              ...(watchMode ? { watchOnly: true } : {}),
            } satisfies PipelineOutput,
            event: `pipeline #${pipe.id} green${progress.fixes ? ` after ${progress.fixes} fix run(s)` : ''}. Ready for review`,
            reply: `Pipeline #${pipe.id} succeeded${progress.fixes ? ` after ${progress.fixes} fix run(s)` : ''}.`,
          });
        }

        if (pipe.status === PIPELINE_STATUS.FAILED) {
          if (watchMode) {
            // E2: a red head is recorded, never fixed — the chain continues (§E)
            const msg = `pipeline #${pipe.id} failed. ${PIPELINE_WATCH_MODE_LABEL} recorded the status and continued`;
            return await finishTerminal(watchTerminal(pipe.id, pipe.status, msg, input.branchName, false));
          }
          // deadline before fix (T16): no fix run starts after the gate
          // deadline — the bottom-of-loop check alone was bypassed by the
          // `continue` after a fix
          if (progress.deadlineAt != null && Date.now() > progress.deadlineAt) {
            return await finishTerminal(this.timeoutOutcome(progress, watchMode, mrBranch, input.branchName));
          }
          if (progress.fixes >= maxFixAttempts) {
            const msg = `pipeline #${pipe.id} still failing after ${maxFixAttempts} fix run(s). Fix manually or retry`;
            return await finishTerminal({
              status: NODE_RUN_STATUS.FAILED,
              output: {
                pipelineId: pipe.id,
                status: pipe.status,
                fixes: progress.fixes,
                branchName: input.branchName ?? undefined,
              } satisfies PipelineOutput,
              event: msg,
              eventData: { pipelineId: pipe.id, error: msg },
              reply: msg,
            });
          }
          // last line of defense (T16): an already-fixed pipeline never
          // spends a second fix, whatever path selected it above
          if (!progress.fixedIds.includes(pipe.id)) {
            progress.fixes++;
            progress.fixedIds.push(pipe.id);
            await this.persist(ctx, node, progress);
            await this.fixRunner.fix({
              ctx,
              node,
              input,
              config,
              pipelineId: pipe.id,
              mrBranch,
              attempt: progress.fixes,
              maxFixAttempts,
              label,
            });
            progress.fixWaitStart = Date.now();
            progress.watchedId = null; // the fix pushed new commits — re-read the head pipeline
            await this.persist(ctx, node, progress);
            continue;
          }
        }

        if (pipe.status === PIPELINE_STATUS.CANCELED || pipe.status === PIPELINE_STATUS.SKIPPED) {
          if (watchMode) {
            // E3: canceled/skipped is recorded the same way — done, watchOnly (§E)
            const msg = `pipeline #${pipe.id} was ${pipe.status}. ${PIPELINE_WATCH_MODE_LABEL} recorded the status and continued`;
            return await finishTerminal(watchTerminal(pipe.id, pipe.status, msg, input.branchName, false));
          }
          const msg = `pipeline #${pipe.id} was ${pipe.status}. Retry the pipeline node after starting a new pipeline`;
          return await finishTerminal({
            status: NODE_RUN_STATUS.FAILED,
            output: {
              pipelineId: pipe.id,
              status: pipe.status,
              fixes: progress.fixes,
              branchName: input.branchName ?? undefined,
            } satisfies PipelineOutput,
            event: msg,
            eventData: { pipelineId: pipe.id, error: msg },
            reply: msg,
          });
        }

        // created | waiting_for_resource | preparing | pending | running → keep waiting
        // manual | blocked → drive it forward by playing manual jobs (bounded)
        if (pipe.status === PIPELINE_STATUS.MANUAL || pipe.status === PIPELINE_STATUS.BLOCKED) {
          const key = String(pipe.id);
          const state = progress.manualPlays[key] ?? { plays: 0, warned: false };
          if (configBool(config, 'play_manual_jobs', true) && state.plays < MAX_MANUAL_PLAYS) {
            const played = await this.playManualJobs(ctx, node.id, pipe.id, hostWarned);
            state.plays += played;
            if (played === 0 && !state.warned) {
              // nothing playable — some manual jobs need a human in the GitLab UI
              state.warned = true;
              await this.support.emitLifecycle(
                ctx.flow.id,
                node.id,
                `pipeline #${pipe.id} is waiting on manual job(s). Playing them via the API; if none start, run them from GitLab`
              );
            }
            progress.manualPlays[key] = state;
            await this.persist(ctx, node, progress);
          }
        }
      } else if (
        input.pipelineId == null &&
        configBool(config, 'auto_trigger_pipeline', true) &&
        !progress.watchedId &&
        !progress.triggerAttempted &&
        !shouldDeferPipelineTrigger(headLookup, inFixGrace)
      ) {
        // no pipeline on the MR head (manual-CI projects don't start one on
        // push) — start it via the API, exactly once per episode. After a fix
        // push this only fires once the grace period elapsed without a new
        // head pipeline appearing.
        progress.triggerAttempted = true;
        await this.persist(ctx, node, progress);
        progress.watchedId = await this.triggerPipeline(ctx, mrIid, mrBranch, node.id);
        await this.persist(ctx, node, progress);
      }

      if (Date.now() > (progress.deadlineAt ?? 0)) {
        return await finishTerminal(this.timeoutOutcome(progress, watchMode, mrBranch, input.branchName));
      }
      // the bounded drive ends after its last permitted poll — before the
      // sleep, so a 1-poll recovery check returns immediately (T16)
      if (args.maxPolls != null && polls >= args.maxPolls) throw new GateRecoveryBoundReachedError();
      // durable wait liveness (step 03): the gate has no run row while it polls —
      // each iteration re-extends the node lease so the reconciler sees it alive
      await this.support.heartbeatLeases(node.id, null);
      await new Promise(r => setTimeout(r, pollMs));
    }
  }

  /**
   * The deadline terminal, shared by the bottom-of-loop check and the
   * before-fix check (T16). FULLY POPULATED from the durable progress —
   * no pipeline ever seen publishes the explicit `pipelineId: null /
   * status "unknown"` shape, never a bare `{}` (step 05).
   */
  private timeoutOutcome(
    progress: GateProgress,
    watchMode: boolean,
    mrBranch: string | null,
    branchName: string | null | undefined
  ): RunOutcome {
    const [seenId, seenStatus = 'unknown'] = progress.lastSeen?.split(':') ?? [];
    const watched = seenId == null ? null : Number(seenId);
    if (watchMode) {
      // E4: the watch-mode deadline publishes rather than blocks (§E)
      const msg = `timed out waiting for the pipeline on ${mrBranch ?? 'the MR'}. ${PIPELINE_WATCH_MODE_LABEL} recorded the status and continued`;
      return watchTerminal(watched, seenStatus, msg, branchName, true);
    }
    const msg = `timed out waiting for the pipeline on ${mrBranch ?? 'the MR'}. Retry the pipeline node`;
    return {
      status: NODE_RUN_STATUS.FAILED,
      output: {
        pipelineId: watched,
        status: seenStatus,
        fixes: progress.fixes,
        branchName: branchName ?? undefined,
        timedOut: true,
      } satisfies PipelineOutput,
      event: msg,
      eventData: { timedOut: true },
      reply: msg,
    };
  }

  /** A fresh progress snapshot (a run's first drive). */
  static fresh(): GateProgress {
    return GateProgressSchema.parse({
      watchedId: null,
      lastSeen: null,
      fixedIds: [],
      triggerAttempted: false,
      fixWaitStart: null,
      manualPlays: {},
      fixes: 0,
      deadlineAt: null,
      attemptId: null,
    });
  }

  private async persist(ctx: FlowCtx, node: NodeRow, progress: GateProgress): Promise<void> {
    await this.progressStore.save(ctx, node.id, progress);
  }

  /** Resolve the MR (iid + git branch) this gate watches — per-branch or flow-level. */
  private async resolveMr(
    ctx: FlowCtx,
    branchName?: string | null
  ): Promise<{ mrIid: number; mrBranch: string | null }> {
    return mrTargetResolver.resolve(ctx, branchName);
  }

  /**
   * Trigger a pipeline for the MR via the GitLab API — MR (merged-results)
   * pipeline first, plain branch pipeline as fallback. Returns the new
   * pipeline id, or null when GitLab refuses (CI rules) — then we keep
   * waiting for a human-started pipeline until the deadline.
   */
  private async triggerPipeline(
    ctx: FlowCtx,
    mrIid: number,
    mrBranch: string | null,
    nodeId: string
  ): Promise<number | null> {
    const repoUrl = ctx.flow.repoUrl ?? '';
    const host = await this.gitHosts.forRepo(repoUrl, ctx.flow.executionMode);
    const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
    await this.support.emitLifecycle(
      ctx.flow.id,
      nodeId,
      `no pipeline found for ${mrBranch ?? 'the MR'}. Triggering one via the git host API…`
    );
    try {
      const p = await host.createCRPipeline(repoUrl, mrIid);
      await this.support.emitLifecycle(ctx.flow.id, nodeId, `pipeline #${p.id} triggered (merge-request pipeline)`);
      return p.id;
    } catch (e1) {
      if (!mrBranch) {
        await this.support.emit(
          ctx.flow.id,
          nodeId,
          EVENT_KIND.ERROR,
          `could not trigger a pipeline: ${errMsg(e1)}. Start it manually from the git host`
        );
        return null;
      }
      try {
        const p = await host.createPipeline(repoUrl, mrBranch);
        await this.support.emitLifecycle(ctx.flow.id, nodeId, `pipeline #${p.id} triggered (branch pipeline)`);
        return p.id;
      } catch (e2) {
        await this.support.emit(
          ctx.flow.id,
          nodeId,
          EVENT_KIND.ERROR,
          `could not trigger a pipeline via the git host API: ${errMsg(e2)}. Start it manually from the git host or check the project's CI rules`
        );
        return null;
      }
    }
  }

  /**
   * Drive a `manual`/`blocked` pipeline forward: play its pending manual jobs
   * via the API. Returns how many jobs were played this cycle. Failures are
   * non-fatal — the next cycle re-reads the pipeline anyway — but no longer
   * silent (T16): each failure kind warns ONCE per drive (the caller's
   * `hostWarned` set, mirroring the head-lookup warning above), so a dead
   * host surfaces in the feed without per-poll spam. Fallbacks unchanged.
   */
  private async playManualJobs(
    ctx: FlowCtx,
    nodeId: string,
    pipelineId: number,
    hostWarned: Set<string>
  ): Promise<number> {
    const repoUrl = ctx.flow.repoUrl ?? '';
    const host = await this.gitHosts.forRepo(repoUrl, ctx.flow.executionMode);
    const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
    let jobs: HostJob[];
    try {
      jobs = (await host.listPipelineJobs(repoUrl, pipelineId)) as HostJob[];
    } catch (e) {
      if (!hostWarned.has('listPipelineJobs')) {
        hostWarned.add('listPipelineJobs');
        await this.support.emitLifecycle(
          ctx.flow.id,
          nodeId,
          `could not list manual jobs on pipeline #${pipelineId} from the git host: ${errMsg(e)}. Retrying`
        );
      }
      jobs = [];
    }
    const playable = jobs.filter(j => j.manual);
    let played = 0;
    for (const j of playable) {
      let ok = true;
      try {
        await host.playJob(repoUrl, j.id);
      } catch (e) {
        ok = false;
        const key = `playJob:${pipelineId}`;
        if (!hostWarned.has(key)) {
          hostWarned.add(key);
          await this.support.emitLifecycle(
            ctx.flow.id,
            nodeId,
            `could not play manual job "${j.name}" (#${j.id}) on pipeline #${pipelineId}: ${errMsg(e)}. Retrying`
          );
        }
      }
      if (ok) {
        played++;
        await this.support.emitLifecycle(
          ctx.flow.id,
          nodeId,
          `played manual job "${j.name}" (#${j.id}) on pipeline #${pipelineId}`
        );
      }
    }
    return played;
  }
}
