import 'server-only';

import { Prisma } from '@prisma/client';
import { db } from '../../db/app';
import { FlowRow } from '../../db/rows';
import { FLOW_STATUS } from '@/constants/flow';
import { gitHostRegistry } from '../ports/gitHost';
import { flowEngine } from '../flowEngine';
import { templateStore } from '../templates/templateStore';
import { worktreeManager } from './worktreeLifecycle';
import { sandboxSweeper } from './sandboxes/sandboxRuntime';
import { Reconciler } from './reconcile/reconciler';
import { moduleLogger } from '../../logging/logger';

const logger = moduleLogger('flow-poller');
import { WaitStore } from './waits/waitStore';
import { JobQueue } from './jobs/jobQueue';
import { WebhookDeliveryHandler } from './jobs/webhookDeliveryHandler';
import { ScheduleFireHandler } from './jobs/scheduleFireHandler';
import { CancelHandler } from './jobs/cancelHandler';
import { MrCreateHandler } from './jobs/mrCreateHandler';
import { EdgeAdvanceHandler } from './jobs/edgeAdvanceHandler';
import { FlowStartHandler } from './jobs/flowStartHandler';
import { mrCreatePayloadSchema } from './jobs/schemas/jobPayloads';
import { ProcessLock } from './locks/processLock';
import { JOB_KIND } from './jobs/constants/jobVocabulary';
import { scheduleFireDedupKey } from './jobs/utils/jobDedupKeys';
import { TRIGGER_SOURCE } from './triggers/constants/triggerSources';
import { COMMENT_STATUS, EVENT_KIND, PIPELINE_STATUS } from '../constants/vocabulary';
import { NODE_STATUS } from '../constants/nodeStatus';
import { isRealMrFlow } from '../utils/runMode';
import { bounceQueuedCopy } from './waits/constants/bounceCopy';
import type { JobHandlers } from './jobs/types/job';

/**
 * FlowPoller — the worker process's tick over active flows (step 03,
 * decisions Q9/Q10): durable wait fires (`nodes.wait_until` + the WaitStore),
 * the template-schedule sweep (enqueues `schedule_fire` jobs — the handler
 * fires and advances `schedule_next_at` in the same transaction as the job's
 * completion), the job sweep (webhook deliveries + schedule fires, claimed
 * with `SKIP LOCKED` leases), the reconcile pass (Reconciler v2 — every
 * non-terminal state, every active flow), the flow-lifecycle passes
 * (complete quiescent flows / heal stuck terminal flows — flow-lifecycle
 * plan §1.3), then per-MR pipeline + discussion polling via the git host
 * port. New open comments bounce the resolve debounce.
 *
 * The tick refuses to run unless THIS process holds the {@link ProcessLock}
 * (the Postgres advisory lock) — a non-holder logs once and idles; the lock
 * makes "keep one server running" code, not a runbook line.
 *
 * Must never: tick without the lock, compare schedules/leases against
 * app-server time, or start background work from the web process (that is
 * this class's one job, in the worker).
 */
export class FlowPoller {
  private started = false;
  private stopped = false;
  private ticking = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The tick currently in flight (never rejects — runTick contains errors); awaited by stop(). */
  private inFlightTick: Promise<void> | null = null;
  /** One-time boot sweeps run once per process, not on every restart after a lock-loss stop. */
  private sweepsStarted = false;
  /** Logged the not-the-writer refusal at most once per process. */
  private loggedLockRefusal = false;
  /** Last open-comment count announced per flow — avoids repeating the wait message every tick. */
  private lastCommentCount = new Map<string, number>();

  private readonly jobs = new JobQueue();
  private readonly webhookDeliveries = new WebhookDeliveryHandler();
  private readonly scheduleFires = new ScheduleFireHandler(this.jobs);
  /** step 06 task 4: the sweep's re-claim finalizes an orphaned cancel intent. */
  private readonly cancels = new CancelHandler();
  /** step 06 task 5: the re-claim path's commit-fix run goes through the
   *  engine's delegate (the SDLC chain's loop — the adopt path picks up the
   *  existing MR on a crashed creation). */
  private readonly mrCreates = new MrCreateHandler(flowEngine, this.jobs, (t, attempt, error) =>
    flowEngine.chain.runBuildCommitFix(
      t.flowId,
      t.buildKey,
      t.branch,
      attempt,
      t.maxAttempts,
      t.approvalRequired,
      error
    )
  );

  /** T06: re-drive journaled post-terminal follow-ons (the terminal landed;
   *  the advance did not) and journaled flow starts. */
  private readonly edgeAdvances = new EdgeAdvanceHandler(flowEngine);
  private readonly flowStarts = new FlowStartHandler(flowEngine);

  private readonly handlers: JobHandlers = {
    [JOB_KIND.WEBHOOK_DELIVERY]: async job => this.webhookDeliveries.handle(job),
    [JOB_KIND.SCHEDULE_FIRE]: async job => this.scheduleFires.handle(job),
    [JOB_KIND.CANCEL]: async job => this.cancels.handle(job),
    [JOB_KIND.MR_CREATE]: async job => {
      const cr = await this.mrCreates.handle(job);
      // T06: a requeued creation that now succeeds resumes the build's
      // edge advance + gate settle — the inline path does the same after
      // its dispatch; completing the job alone stranded the downstream.
      // `null` = recorded failure (the handler already handed the build
      // back) — no advance. The advance is journaled, so a failure here
      // requeues its own intent even though this job already completed
      // inside the persist transaction.
      if (!cr) return;
      const parsed = mrCreatePayloadSchema.safeParse(job.payload);
      if (!parsed.success || !parsed.data.emitNodeKey) return;
      await flowEngine.chain.advanceAfterMrCreate(
        parsed.data.flowId,
        parsed.data.emitNodeKey,
        parsed.data.gateKey ?? null
      );
    },
    [JOB_KIND.EDGE_ADVANCE]: async job => this.edgeAdvances.handle(job),
    [JOB_KIND.FLOW_START]: async job => this.flowStarts.handle(job),
  };

  constructor(
    private readonly lock: ProcessLock,
    private readonly reconciler: Reconciler = new Reconciler(),
    private readonly waits: WaitStore = flowEngine.waitsStore
  ) {}

  /** Start the tick loop (idempotent). One-time sweeps first: worktrees —
   *  resume what a restart interrupted — and sandboxes — destroy the
   *  containers of stale rows nothing live claims. */
  start(intervalMs = 30_000): void {
    if (this.started && !this.stopped) return;
    this.started = true;
    this.stopped = false;
    if (!this.sweepsStarted) {
      this.sweepsStarted = true;
      // one-time worktree sweep (fire-and-forget): resume recorded removals,
      // prune, and reconcile workspaces/<flowId> dirs against the flows table
      void worktreeManager
        .sweepWorktrees()
        .catch((e: unknown) => logger.warn({ err: e }, 'worktree sweep failed'));
      // one-time sandbox sweep (fire-and-forget): reconcile stale `sandboxes`
      // rows against the nodes/flows that own them — a failed sweep never
      // blocks boot (the next start retries it)
      void sandboxSweeper
        .sweepSandboxes()
        .catch((e: unknown) => logger.warn({ err: e }, 'sandbox sweep failed'));
    }
    // NOTE (step 03): no wait re-arm pass — waits are durable
    // (`nodes.wait_until`); the first tick's sweep resumes them
    this.scheduleTick(intervalMs);
  }

  /**
   * Stop scheduling new ticks and await the tick already in flight (T02):
   * the worker calls this on lock loss and on SIGTERM BEFORE releasing the
   * writer lock, so the lock is never handed to a successor while this
   * process is still writing. Restartable via start() (lock re-acquire).
   * The in-flight promise never rejects (runTick contains tick errors),
   * so stop() resolves once the current tick has drained.
   */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    await this.inFlightTick;
  }

  private scheduleTick(intervalMs: number): void {
    if (this.stopped || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.runTick(intervalMs);
    }, intervalMs);
    this.timer.unref?.();
  }

  /**
   * One tick, serialized. NEVER rejects: a failing phase (or a failing read
   * between phases) is logged and the next tick is still scheduled — a
   * transient DB error must not take the worker down.
   */
  private async runTick(intervalMs: number): Promise<void> {
    if (this.stopped) return;
    if (this.ticking) {
      this.scheduleTick(intervalMs);
      return;
    }
    this.ticking = true;
    const tickPromise = (async () => {
      try {
        await this.tick();
      } catch (e: unknown) {
        this.logPhaseError('tick', e);
      } finally {
        this.ticking = false;
        this.scheduleTick(intervalMs);
      }
    })();
    this.inFlightTick = tickPromise;
    try {
      await tickPromise;
    } finally {
      if (this.inFlightTick === tickPromise) this.inFlightTick = null;
    }
  }

  private logPhaseError(phase: string, e: unknown): void {
    logger.warn({ err: e, phase }, 'tick phase failed');
  }

  private async tick(): Promise<void> {
    // single-writer gate: without the advisory lock this process must not
    // run ANY time-driven engine work — log once and idle. verifyHeld
    // re-probes pg_locks on the lock connection each tick (T02), so a dead
    // or half-open lock connection stops ticking instead of trusting the
    // stale `held` flag; on loss the lock fires onLost (worker stops us)
    // and this tick returns here.
    if (!(await this.lock.verifyHeld())) {
      if (!this.loggedLockRefusal) {
        this.loggedLockRefusal = true;
        logger.warn(
          'this process does not hold the writer lock. Ticks idle ' +
            '(another worker owns the poller/reconciler; see /api/health)'
        );
      }
      return;
    }
    this.loggedLockRefusal = false;

    try {
      await this.waits.sweepDueWaits();
    } catch (e: unknown) {
      this.logPhaseError('sweepDueWaits', e);
    }
    try {
      await this.processTemplateSchedules();
    } catch (e: unknown) {
      this.logPhaseError('processTemplateSchedules', e);
    }
    try {
      await this.jobs.sweepDue(this.handlers);
    } catch (e: unknown) {
      this.logPhaseError('jobSweep', e);
    }
    // T24 retention: prune terminal jobs past the retention window
    // (bounded batch per tick — see JobQueue.pruneTerminalJobs).
    try {
      await this.jobs.pruneTerminalJobs();
    } catch (e: unknown) {
      this.logPhaseError('pruneTerminalJobs', e);
    }
    try {
      await this.reconcileActiveFlows();
    } catch (e: unknown) {
      this.logPhaseError('reconcileActiveFlows', e);
    }
    try {
      await this.reconciler.reconcileFlowLifecycle();
    } catch (e: unknown) {
      this.logPhaseError('reconcileFlowLifecycle', e);
    }
    // T11: the sandbox sweep runs EVERY tick (not just at startup) — a node
    // that crashed mid-verify leaves a `running` row whose lease expired;
    // the lease-aware sweep reclaims its container here, in-process,
    // without waiting for the next worker restart. Idempotent: live rows
    // (active flow + running node + live lease + live container) survive.
    try {
      // reapPreviews: false — a live preview sandbox (node not running by
      // design) lives until user teardown / run adoption / the startup
      // sweep; the tick only reclaims crashed-run rows (expired lease).
      await sandboxSweeper.sweepSandboxes({ reapPreviews: false });
    } catch (e: unknown) {
      this.logPhaseError('sweepSandboxes', e);
    }

    const activeFlowIds = new Set(
      (
        await db.prisma.flow.findMany({ where: { status: FLOW_STATUS.ACTIVE }, select: { id: true } })
      ).map(r => r.id)
    );
    const flows = await db.prisma.flow.findMany({
      where: {
        status: FLOW_STATUS.ACTIVE,
        OR: [{ mrIid: { not: null } }, { branches: { some: { mrIid: { not: null } } } }],
      },
      select: {
        id: true,
        taskId: true,
        name: true,
        status: true,
        mrUrl: true,
        mrIid: true,
        mrBranch: true,
        repoUrl: true,
        gitlabProjectId: true,
        executionMode: true,
        repoId: true,
        templateId: true,
        templateGraph: true,
        triggerPayload: true,
        worktreeDir: true,
        worktreeBranch: true,
        kind: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    for (const f of flows) {
      // dry-run exclusion (task 27, design §7): a dry-run flow's MRs are the
      // simulation harness's fabrications — the poller's MR duties must never
      // resolve them against the real git host
      if (!isRealMrFlow(f.executionMode)) continue;
      try {
        // Phase 3C: iterate over branches with MRs, then the flow-level MR
        const branchMRs = await db.prisma.branch.findMany({
          where: { flowId: f.id, mrIid: { not: null } },
          select: { mrIid: true, name: true },
        });
        if (branchMRs.length > 0) {
          for (const b of branchMRs) {
            if (b.mrIid == null) continue;
            await this.checkPipeline(f as unknown as FlowRow, b.mrIid, b.name);
            await this.checkDiscussions(f as unknown as FlowRow, b.mrIid, b.name);
          }
        } else if (f.mrIid) {
          await this.checkPipeline(f as unknown as FlowRow, f.mrIid);
          await this.checkDiscussions(f as unknown as FlowRow, f.mrIid);
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        await db.emitEvent(f.id, null, EVENT_KIND.ERROR, `poll: ${msg}`);
      }
    }
    this.pruneCommentCounts(activeFlowIds);
  }

  /** Reconciler pass over every active flow (idempotent, every tick). */
  private async reconcileActiveFlows(): Promise<void> {
    const flows = await db.prisma.flow.findMany({ where: { status: FLOW_STATUS.ACTIVE }, select: { id: true } });
    for (const f of flows) {
      try {
        await this.reconciler.reconcileFlow(f.id);
      } catch (e: unknown) {
        this.logPhaseError(`reconcile ${f.id}`, e);
      }
    }
  }

  /** Drop comment-count dedup keys for flows that are no longer active MR pollers. */
  private pruneCommentCounts(activeFlowIds: Set<string>): void {
    for (const key of [...this.lastCommentCount.keys()]) {
      const flowId = key.includes(':') ? key.slice(0, key.indexOf(':')) : key;
      if (!activeFlowIds.has(flowId)) this.lastCommentCount.delete(key);
    }
  }

  /**
   * Fire due `schedule` flow triggers (Phase 4C) through the job queue: the
   * sweep only ENQUEUES (idempotent — dedup key `template:<id>:<fireAt>`);
   * the claimed job starts the flow and advances `schedule_next_at` in the
   * same transaction as its completion. The old advance-then-fire order
   * silently dropped a fire on a crash between the two writes (step 03).
   */
  private async processTemplateSchedules(): Promise<void> {
    const templates = await db.prisma.flowTemplate.findMany({
      where: { scheduleNextAt: { not: null } },
      select: { id: true, trigger: true, scheduleNextAt: true },
    });
    const now = Date.now();
    for (const t of templates) {
      const due = t.scheduleNextAt ? t.scheduleNextAt.getTime() : NaN;
      if (Number.isNaN(due) || now < due) continue;
      const trigger = (() => {
        try {
          return (t.trigger && typeof t.trigger === 'object' ? t.trigger : {}) as Record<string, unknown>;
        } catch {
          return {};
        }
      })();
      const intervalMin =
        typeof trigger.interval_min === 'number' && trigger.interval_min > 0 ? trigger.interval_min : 60;
      await this.jobs.enqueue({
        kind: JOB_KIND.SCHEDULE_FIRE,
        dedupKey: scheduleFireDedupKey(t.id, due),
        payload: { templateId: t.id, fireAt: due, intervalMin },
      });
    }
  }

  private async checkPipeline(f: FlowRow, mrIid: number, branchName?: string): Promise<void> {
    const repoUrl = f.repoUrl ?? '';
    const host = await gitHostRegistry.forRepo(repoUrl);
    const cr = await host.getChangeRequest(repoUrl, mrIid).catch(() => null);
    const pipe = cr?.headPipeline;
    if (!pipe) return;
    const prev = branchName
      ? await db.prisma.event.findFirst({
          where: { flowId: f.id, type: EVENT_KIND.PIPELINE, data: { path: ['branchName'], equals: branchName } },
          orderBy: { createdAt: 'desc' },
          select: { data: true },
        })
      : await db.prisma.event.findFirst({
          where: {
            flowId: f.id,
            type: EVENT_KIND.PIPELINE,
            OR: [
              { data: { path: ['branchName'], equals: Prisma.DbNull } },
              { data: { path: ['branchName'], equals: '' } },
            ],
          },
          orderBy: { createdAt: 'desc' },
          select: { data: true },
        });
    const prevStatus =
      prev?.data && typeof prev.data === 'object' ? ((prev.data as { status?: string }).status ?? null) : null;
    if (pipe.status === prevStatus) return;

    // While the gate node is running it owns pipeline reporting (it watches the
    // MR head and emits node-scoped status events) — the poller only steps in
    // to (re)trigger the gate on a fresh failure, so the two writers never
    // fight over the displayed status. The gate node is the one that waits on
    // the pipeline event (role lookup, not the "pipeline" key constant).
    const gateKey = await templateStore.waitNodeKey(f.id, 'pipeline');
    const gateStatus = gateKey
      ? (
          await db.prisma.node.findFirst({
            where: { flowId: f.id, nodeKey: gateKey },
            select: { status: true },
          })
        )?.status
      : undefined;
    if (gateStatus !== NODE_STATUS.RUNNING) {
      // stamped with the owning gate node so the feed routes it (§3.3)
      await db.emitEvent(f.id, null, EVENT_KIND.PIPELINE, `pipeline ${pipe.status}${branchName ? ` (${branchName})` : ''}`, {
        status: pipe.status,
        id: pipe.id,
        branchName: branchName ?? undefined,
        nodeKey: gateKey ?? undefined,
      });
    }

    if (pipe.status === PIPELINE_STATUS.FAILED && gateKey) {
      // the pipeline gate owns fixes — trigger it; the gateway claim (step 06)
      // is the duplicate fence against the webhook path's identical trigger.
      // E-R1: a gateless flow keeps the useful status event above but gets NO
      // trigger — the chain's gateless throw would otherwise spam `poll:` errors.
      await flowEngine.chain.triggerPipelineGate(f.id, pipe.id, undefined, TRIGGER_SOURCE.POLLER);
    }
  }

  private async checkDiscussions(f: FlowRow, mrIid: number, branchName?: string): Promise<void> {
    const repoUrl = f.repoUrl ?? '';
    const comments = await (await gitHostRegistry.forRepo(repoUrl)).listComments(repoUrl, mrIid).catch(() => null);
    if (!comments) return;
    const newOpen = await flowEngine.ingest.ingestComments(f.id, comments, mrIid);
    const openCount = await db.prisma.comment.count({
      where: { flowId: f.id, status: COMMENT_STATUS.OPEN, mrIid },
    });
    if (newOpen > 0 && openCount > 0) {
      // debounce: each new open comment restarts the quiet period on the
      // debounced resolve wait — the durable wait sweep fires it once the
      // flow has been quiet for the delay and the pipeline gate is clear
      await flowEngine.waitsStore.bounceCommentWaits(f.id);
      const countKey = branchName ? `${f.id}:${branchName}` : f.id;
      if (this.lastCommentCount.get(countKey) !== openCount) {
        this.lastCommentCount.set(countKey, openCount);
        // F4 (review-standalone-flows.md): the announce names the WAITING
        // node (the shared node-neutral copy) — no debounced-comments
        // listener holds a wait ⇒ nothing was queued, no phantom announce
        const waitingKey = await templateStore.waitNodeKey(f.id, 'comments');
        if (!waitingKey) return;
        const delayMs = await flowEngine.waitsStore.resolveDelayMs(f.id);
        await db.emitEvent(
          f.id,
          null,
          EVENT_KIND.LIFECYCLE,
          `${openCount} open comment(s)${branchName ? ` (${branchName})` : ''}.` +
            bounceQueuedCopy(
              waitingKey,
              (await flowEngine.waitsStore.resolveScheduleClock(f.id)) ?? FlowPoller.clockIn(delayMs),
              Math.round(delayMs / 60_000)
            ),
          { nodeKey: waitingKey }
        );
      }
    }
  }

  /** Fallback clock text ("14:32") when the schedule wasn't readable. */
  private static clockIn(delayMs: number): string {
    return new Date(Date.now() + delayMs).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
}
