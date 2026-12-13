import 'server-only';

import { resolveAgentRunModel } from '../../../modelSpec';
import { settingString } from '../../../schemas/settingValues';
import { type AgentPort, type AgentRunResult, type AgentStartSpec } from '../../ports/agentPort';
import type { FlowContextHelper } from '../../nodes/shared/runContext/flowContextHelper';
import type { FlowCtx } from '../../nodes/shared/runContext/types/flowContext';
import type { NodeSupport } from '../../nodes/shared/nodeSupport';
import { engineParts } from '@/lib/composition/container';
import { StreamBuffer } from '../streamBuffer';
import { moduleLogger } from '../../../logging/logger';
import { ToolPairer } from '../toolPairer';
import { TranscriptCapture } from '../../transcript/transcriptCapture';
import type { ToolEmitFn } from '../types/toolEmitFn';
import type {
  AgentPortRegistry,
  AgentRunnerDatabase,
  AgentStartInput,
  AppConfig,
  ExecuteRunOptions,
  ExecuteRunResult,
  Started,
  WorktreeRunManager,
} from '../types/agentRunTypes';
import type { UsageTracker } from '../usageTracker/usageTracker';
import type { RunCostSummary } from '../types/runCostSummary';
import { RunSupersededError } from '../../errors/runSupersededError';
import { EVENT_KIND, RUN_STATUS, SETTING_KEY } from '../../constants/vocabulary';
import { NODE_LEASE_HEARTBEAT_MS } from '../../constants/leases';
import { EVENT_CODE } from '@/constants/eventCodes';

const logger = moduleLogger('agent-runner');

/**
 * Starts and supervises agent runs on the flow's configured runtime (a vendor
 * `AgentPort` resolved from the port registry): model resolution, run-row
 * persistence, event streaming (buffered), and usage/cost capture.
 */
export class AgentRunner {
  constructor(
    private readonly ctxHelper: FlowContextHelper,
    protected readonly support: NodeSupport,
    private readonly usage: UsageTracker,
    private readonly database: AgentRunnerDatabase,
    private readonly appConfig: AppConfig,
    private readonly ports: AgentPortRegistry,
    private readonly worktrees: WorktreeRunManager
  ) {}

  /** Start an agent run on the flow's configured runtime (port by exec mode). */
  async startAgent(ctx: FlowCtx, input: AgentStartInput): Promise<Started> {
    const mode = this.ctxHelper.execMode(ctx);
    const port = await this.ports.forMode(mode);
    // Model resolution: per-run → settings → env; local runs always pin a concrete id.
    const model = resolveAgentRunModel(
      input.model,
      await this.database.getSetting(SETTING_KEY.DEFAULT_MODEL, settingString, ''),
      this.appConfig.defaultModel(),
      mode,
      port.fallbackModels
    );
    const spec: AgentStartSpec = {
      prompt: input.prompt,
      mode: input.mode,
      name: input.name,
      model: model ?? null,
      followUpOn: input.followUpOn ?? null,
      startingRef: input.startingRef,
      autoCreatePR: input.autoCreatePR,
      customSubagents: input.customSubagents,
      settingSources: input.settingSources?.length ? input.settingSources : undefined,
      env: input.env,
    };
    if (port.execMode === 'local') {
      // worktree-aware cwd: the flow's worktree when it has one, else the
      // registered checkout (the hub). Nodes pass input.cwd to pin a
      // freshly-created worktree before the flow row read would see it.
      spec.workspace = this.ctxHelper.requireRunCwd(ctx);
      // Option B: an unpinned MUTATING run is ensured into the flow worktree —
      // the node pin (input.cwd) always wins; plan runs stay on the hub.
      const ensured = await this.worktrees.ensureForRun(ctx, {
        mode: input.mode,
        cwd: input.cwd,
        nodeId: input.nodeId ?? null,
        defaultBranch: this.ctxHelper.buildBranch(ctx),
      });
      spec.cwd = input.cwd ?? ensured.cwd;
      // §3.4 (single assembly — no post-assembly mutation): the worktree
      // ensure only binds the cwd. The deps-setup advisory the ensure
      // produced is authored once by the prompt owner — build's context
      // builder / the refine append — never appended again in the harness.
    } else {
      spec.repos = ctx.flow.repoUrl
        ? [{ url: ctx.flow.repoUrl, startingRef: input.startingRef ?? ctx.repo?.defaultBranch ?? 'main' }]
        : undefined;
    }
    return port.start(spec);
  }

  /**
   * Run an agent to completion: persist the run row, stream events, capture
   * usage/cost, and throw on a non-FINISHED terminal status.
   */
  async executeRun(
    ctx: FlowCtx,
    nodeId: string,
    start: () => Promise<Started>,
    label: string,
    options?: ExecuteRunOptions
  ): Promise<ExecuteRunResult> {
    const { flow } = ctx;
    const mode = this.ctxHelper.execMode(ctx);
    const port: AgentPort = await this.ports.forMode(mode);
    const ownsNodeStatus = options?.ownsNodeStatus !== false;
    const attemptAtStart =
      options?.attemptId ??
      (await this.database.prisma.node.findUnique({ where: { id: nodeId }, select: { attemptId: true } }))?.attemptId;
    // step 08 (Invariant 10): the claim-minted capability token rides the
    // startup run row — durable truth the agent-tools endpoint validates
    // against (the in-process registry is only the claim→row carrier).
    const apiToken = ownsNodeStatus && attemptAtStart ? engineParts.attemptRegistry.apiTokenOf(nodeId) : null;
    if (ownsNodeStatus && attemptAtStart) {
      await this.support.registerStartupRun(flow.id, nodeId, attemptAtStart, apiToken);
    }
    const startedAt = Date.now();
    const { agentId, runId } = await start();
    try {
      // T05: the attempt captured at executeRun start fences the run-row
      // upgrade — a superseded run's persist throws RunSupersededError and
      // closes none of the successor's rows.
      await this.support.persistRun(flow.id, nodeId, agentId, runId, apiToken, attemptAtStart ?? undefined);
      const runRowId = (await this.database.prisma.run.findFirst({ where: { runRef: runId }, select: { id: true } }))
        ?.id;
      if (!runRowId) throw new Error(`run row missing after persist for ${runId}`);
      const startedWhileRunning = attemptAtStart != null;
      await this.database.emitEvent(
        flow.id,
        nodeId,
        EVENT_KIND.LIFECYCLE,
        `${label} started (${mode})`,
        {
          agentId,
          runId,
          run_id: runId,
          mode,
        },
        undefined,
        {
          code: EVENT_CODE.AGENT_RUN_STARTED,
          correlationId: runId,
          attemptId: attemptAtStart ?? undefined,
        }
      );

      // durable liveness (step 03): while the stream is pending, heartbeat the
      // node + run leases so a reconciler in another process (the worker) sees
      // this stage as alive — the loop below can legitimately run for minutes
      // between callbacks, so liveness cannot hang off stream events
      const leaseHeartbeat = setInterval(() => {
        void this.support.heartbeatLeases(nodeId, runRowId).catch((e: unknown) => {
          this.logStreamEmitFailure('lease heartbeat', flow.id, nodeId, e);
        });
      }, NODE_LEASE_HEARTBEAT_MS);

      const stream = new StreamBuffer(flow.id, nodeId, runId);
      // task 22 (use case 8c): the transcript capture rides the SAME seam the
      // tool events stream through — every terminal emit records one capped,
      // token-redacted entry; the payload rides the outcome side-channel and
      // persists inside the terminal batch (F2, the usage-capture pattern).
      const transcript = new TranscriptCapture(apiToken);
      // the stream-callback contract is `void`, so the emit is explicitly
      // supervised here: a failed write is logged, never an unhandled rejection
      const emitTool: ToolEmitFn = (name, status, callId, args, result, startedAtMs) => {
        transcript.observe(name, status, args, startedAtMs);
        void this.database
          .emitEvent(flow.id, nodeId, EVENT_KIND.TOOL, `${name}: ${status}`, {
            run_id: runId,
            callId,
            name,
            status,
            args: args != null ? JSON.stringify(args) : undefined,
            result,
            durationMs: startedAtMs != null ? Date.now() - startedAtMs : undefined,
          })
          .catch((e: unknown) => this.logStreamEmitFailure('tool event emit', flow.id, nodeId, e));
      };
      const pairTool = new ToolPairer(emitTool);

      let result: AgentRunResult | undefined;
      let costSummary: RunCostSummary = {};
      let streamError: unknown;
      const callbacks = {
        onStatus: (s: string) => {
          void this.database
            .emitEvent(flow.id, nodeId, EVENT_KIND.STATUS, `run ${s}`, { run_id: runId })
            .catch((e: unknown) => this.logStreamEmitFailure('status event emit', flow.id, nodeId, e));
        },
        onAssistant: (t: string) => stream.push('assistant', t),
        onThinking: (t: string) => stream.push('thinking', t),
        onTool: (
          name: string,
          status: string,
          args: unknown,
          callId: string | undefined,
          extra: { result?: unknown } | undefined
        ) => {
          stream.flushBeforeTool();
          return port.execMode === 'local'
            ? pairTool.handle(name, status, args, callId, extra)
            : emitTool(
                name,
                status,
                callId ?? `${name}_${Date.now().toString(36)}`,
                args,
                extra?.result == null
                  ? undefined
                  : typeof extra.result === 'string'
                    ? extra.result
                    : JSON.stringify(extra.result)
              );
        },
      };
      try {
        try {
          const out = await port.stream({ agentId, runId }, callbacks);
          result = out.result;
          if (out.sessionId) await this.support.setRunAgentId(runId, out.sessionId);
          try {
            costSummary = await this.usage.captureRunUsage({
              runRowId,
              result,
              runId,
              port,
              cloudAgentId: port.execMode === 'cloud' ? agentId : undefined,
            });
          } catch (usageErr) {
            logger.error({ err: usageErr }, 'usage capture failed');
          }
        } catch (e) {
          streamError = e;
        } finally {
          stream.flushAll();
        }
      } finally {
        clearInterval(leaseHeartbeat);
        const runRowStatus = result?.status === RUN_STATUS.FINISHED ? RUN_STATUS.FINISHED : RUN_STATUS.ERROR;
        // api_token cleared with the run close (step 08): the agent is done —
        // its capability token must not outlive the run it was minted for.
        // updateMany keeps the raw write's no-op-on-missing-row semantics.
        await this.database.prisma.run.updateMany({
          where: { runRef: runId },
          data: { status: runRowStatus, leaseUntil: null, apiToken: null, updatedAt: new Date() },
        });
      }

      if (streamError) throw streamError;
      if (!result) {
        throw new Error(`${label} ended without a result`);
      }

      const durationMs = costSummary.durationMs ?? result.durationMs ?? Date.now() - startedAt;
      if (costSummary.durationMs == null) {
        await this.usage.persistUsage(runRowId, { durationMs });
      }

      if (result.status !== RUN_STATUS.FINISHED) {
        await this.database.emitEvent(
          flow.id,
          nodeId,
          EVENT_KIND.ERROR,
          `${label} ended with ${result.status}`,
          {
            run_id: runId,
          },
          undefined,
          {
            code: EVENT_CODE.AGENT_RUN_ERRORED,
            correlationId: runId,
            attemptId: attemptAtStart ?? undefined,
          }
        );
        throw new Error(`${label} ended with status ${result.status}`);
      }

      const ownsNodeStatus = options?.ownsNodeStatus !== false;
      if (ownsNodeStatus && startedWhileRunning && attemptAtStart) {
        const nodeNow = await this.database.prisma.node.findUnique({
          where: { id: nodeId },
          select: { attemptId: true, status: true },
        });
        if (nodeNow?.attemptId !== attemptAtStart) {
          await this.database.emitEvent(
            flow.id,
            nodeId,
            EVENT_KIND.LIFECYCLE,
            `${label} result arrived after the node was already ${nodeNow?.status ?? 'unknown'}. Ignoring`,
            { run_id: runId }
          );
          throw new RunSupersededError(nodeId, nodeNow?.status ?? 'unknown', runId);
        }
      }

      await this.database.emitEvent(
        flow.id,
        nodeId,
        EVENT_KIND.LIFECYCLE,
        `${label} finished`,
        {
          run_id: runId,
          durationMs,
          tokens: costSummary.tokens,
          cost: costSummary.costCents != null ? Math.round(costSummary.costCents) / 100 : undefined,
          costCents: costSummary.costCents != null ? Math.round(costSummary.costCents) : undefined,
          estimated: costSummary.estimated || undefined,
          model: costSummary.model,
        },
        undefined,
        {
          code: EVENT_CODE.AGENT_RUN_FINISHED,
          correlationId: runId,
          attemptId: attemptAtStart ?? undefined,
        }
      );
      const transcriptPayload = transcript.payload();
      return {
        result,
        usage: costSummary,
        ...(transcriptPayload ? { transcript: transcriptPayload } : {}),
      };
    } finally {
      if (port.hasActiveRun(runId)) {
        port.releaseActiveRun(runId);
      }
    }
  }

  /** Log a failed fire-and-forget emit with the ids that make it diagnosable. */
  private logStreamEmitFailure(what: string, flowId: string, nodeId: string, e: unknown): void {
    logger.warn({ err: e, flowId, nodeId }, `${what} failed`);
  }
}
