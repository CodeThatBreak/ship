import 'server-only';

import {
  cursorAgent,
  type AgentRunResult,
  type ModelSelection,
  type SDKSettingSource,
  type TokenUsage,
} from '../cursorSdk';
import type { StreamCallbacks } from '../utils/sdkMessageDispatch';
import { parseModelSpec } from '../../modelSpec';
import { moduleLogger } from '../../logging/logger';
import { db, type Database } from '../../db/app';

const logger = moduleLogger('local-agent');
import { pinnedProcessService } from '../../composition/processServices';
import { SETTINGS_KEYS } from '@/constants/settings';
import { settingBoolean, settingNumber } from '../../schemas/settingValues';
import { GIT_FETCH_TIMEOUT_MS } from '../../git/commandExecutor/constants/index';
import { gitCommandExecutor } from '../../git/commandExecutor/gitCommandExecutor';
import { BranchNameValidator } from '../../git/branchNameValidator';
import { refspecFor } from '../../git/remoteRefspec';
import { AgentBranchCheckoutError, AgentRunTimeoutError } from '../../engine/ports/agentErrors';
import { LocalAgentHost } from './host/localAgentHost';
import type { LocalAgentHostRunInput } from './host/types/localAgentHostTypes';

export interface LocalAgentInput {
  prompt: string;
  workspace: string; // local repo path
  mode?: 'agent' | 'plan';
  model?: string;
  branch?: string; // checkout before starting — a failed checkout fails the run
  sessionId?: string; // resume a previous local agent (follow-ups)
  cwd?: string; // worktree override (defaults to workspace)
  /** ambient setting layers supplying MCP servers (Cursor local.settingSources) */
  settingSources?: SDKSettingSource[];
  /**
   * Per-run env vars injected into the agent's shell (`AgentStartSpec.env` —
   * declared secrets and the agent-tools capability token). Merged over the
   * scrubbed server env inside the agent host child.
   */
  env?: Record<string, string>;
}

export interface LocalEvent {
  kind: 'assistant' | 'thinking' | 'tool' | 'status';
  text?: string;
  name?: string;
  status?: string;
  args?: unknown;
  callId?: string;
  result?: string;
}

/**
 * Token usage for a local run. The SDK surfaces real per-run token counts on
 * the run result (unlike ACP, which reported none), so these are populated
 * whenever the runtime reports usage. Fields stay optional so consumers keep
 * one code path with cloud runs.
 */
export interface LocalUsage {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  durationMs?: number;
  model?: string;
  raw?: unknown;
}

export interface LocalRunResult {
  result: AgentRunResult;
  /** the follow-up handle (the SDK agent id) to persist for refine/chat */
  sessionId: string | null;
  usage: LocalUsage | null;
}

export interface LocalSessionInspection {
  /** the last turn finished cleanly */
  completed: boolean;
  /** assistant text from the last turn ("" when the turn never produced any) */
  text: string;
}

/**
 * Local agent integration: drives local agent runs through the per-run agent
 * host child process (`LocalAgentHost` forks `worker/agentHost/main.ts` for
 * every run, so the agent loop — and every shell it spawns — runs in a
 * scrubbed environment instead of inheriting the server's). This adapter adds
 * the local-only concerns (branch checkout, worktree cwd, settings defaults)
 * and maps the host's results into the LocalRunResult shape the engine
 * consumes. Model resolution, the key check and the persisted-session probe
 * stay in-process in the parent (`cursorAgent`): they spawn no shells.
 */
export class LocalAgentService {
  constructor(private readonly database: Pick<Database, 'getSetting'>) {}

  /** True if this server process still owns the given local run (false after restart). */
  hasActiveRun(runId: string): boolean {
    return localAgentHost.hasActiveRun(runId);
  }

  async defaults(): Promise<{
    force: boolean;
    sandbox: boolean;
    timeoutMs: number;
  }> {
    return {
      force: await this.database.getSetting(SETTINGS_KEYS.LOCAL_AGENT_FORCE, settingBoolean, true),
      sandbox: await this.database.getSetting(SETTINGS_KEYS.LOCAL_AGENT_SANDBOX, settingBoolean, false),
      timeoutMs: await this.database.getSetting(SETTINGS_KEYS.LOCAL_AGENT_TIMEOUT_MS, settingNumber, 30 * 60 * 1000),
    };
  }

  /**
   * Whether the local runtime is usable: the agent host children run the
   * @cursor/sdk agent loop (Node >= 22.13) and authenticate with the stored
   * Cursor API key.
   */
  async cliAvailable(): Promise<boolean> {
    return cursorAgent.available();
  }

  /**
   * Models available to the authenticated account (Cursor.models.list).
   * Returns null when the catalog is unreachable — callers fall back to
   * FALLBACK_MODELS.
   */
  async listModels(): Promise<string[] | null> {
    return cursorAgent.listModels();
  }

  /** Full catalog (with parameters/variants for fast mode + effort UI). */
  async listCatalog() {
    return cursorAgent.listCatalog();
  }

  /**
   * Make sure the workspace is on the requested branch — or, when the branch
   * itself cannot be checked out, detached at its origin ref. Ordered fallbacks
   * (each strictly widens the previous):
   *  1. plain switch — the branch exists locally or DWIM-creates off origin;
   *  2. `switch -c` off origin/<branch> — covers DWIM being off;
   *  3. detached at origin/<branch> — covers the branch being checked out in
   *     another worktree (git's same-branch guard): a fresh `-c` can never fix
   *     that, the branch already exists, so the run starts at the same commit
   *     without stealing the ref.
   *
   * `switch` (not `checkout`) so the `--end-of-options` guard survives on the
   * git versions developers actually run: `checkout` only learned to parse it
   * in git 2.44, and older gits treat it as a pathspec and refuse — every
   * attempt then failed on a machine that had no other problem.
   *
   * Throws when every switch fails — starting the run on whatever ref the
   * workspace already had on is silent wrong work, the worst failure class.
   */
  private async ensureBranch(workspace: string, branch: string): Promise<void> {
    await BranchNameValidator.assertValid(branch);
    const prefix = ['-C', workspace];
    // Explicit refspec, not a bare branch name: a narrow clone (single-branch
    // is common) fetches a named branch into FETCH_HEAD only, so `origin/
    // <branch>` would never resolve and attempts 2/3 could not run.
    await gitCommandExecutor
      .run([...prefix, 'fetch', 'origin', '--end-of-options', refspecFor(branch)], {
        timeout: GIT_FETCH_TIMEOUT_MS,
      })
      .catch(() => {});
    const { stdout: cur } = await gitCommandExecutor.run([...prefix, 'rev-parse', '--abbrev-ref', 'HEAD']);
    if (cur.trim() === branch) return;
    const attempts: readonly string[][] = [
      ['switch', '--end-of-options', branch],
      ['switch', '-c', branch, '--end-of-options', `origin/${branch}`],
      ['switch', '--detach', '--end-of-options', `origin/${branch}`],
    ];
    let lastError: unknown = null;
    for (const args of attempts) {
      try {
        await gitCommandExecutor.run([...prefix, ...args]);
        return;
      } catch (e: unknown) {
        lastError = e;
      }
    }
    throw new AgentBranchCheckoutError(branch, workspace, lastError);
  }

  /**
   * Parse the raw model spec and pin fast mode off in the parent — the child
   * receives the resolved ModelSelection and passes it to the SDK verbatim.
   */
  private async resolveRunModel(raw: string | undefined): Promise<ModelSelection | undefined> {
    const parsed = parseModelSpec(raw);
    return parsed ? await cursorAgent.resolveModel(parsed) : undefined;
  }

  /**
   * Spawn a local agent run in its own agent host child process.
   *
   * Performs branch checkout, resolves the model and API key in-process, and
   * forks the child whose first send is issued before returning so
   * agentId/runId are real. Consume events and the final result via
   * streamRun(runId, callbacks).
   */
  async createRun(input: LocalAgentInput): Promise<{ agentId: string; runId: string }> {
    if (!(await cursorAgent.available())) {
      throw new Error(
        'Local agent runs require Node 22.13+ and the Cursor API key. Set the key in Settings, then Integrations, then Harness.'
      );
    }
    const opts = await this.defaults();
    if (input.branch && input.mode !== 'plan') {
      // A failed checkout fails the run BEFORE the agent starts — running on
      // the workspace's existing ref after an explicit branch request is the
      // silent-wrong-work failure the AgentBranchCheckoutError exists for.
      await this.ensureBranch(input.workspace, input.branch);
    }

    const run: LocalAgentHostRunInput = {
      prompt: input.prompt,
      cwd: input.cwd ?? input.workspace,
      ...(input.mode ? { mode: input.mode } : {}),
      model: await this.resolveRunModel(input.model),
      sandbox: opts.sandbox,
      force: opts.force,
      ...(input.sessionId ? { resumeAgentId: input.sessionId } : {}),
      ...(input.settingSources?.length ? { settingSources: input.settingSources } : {}),
      ...(input.env ? { env: input.env } : {}),
      apiKey: await cursorAgent.apiKey(),
    };
    return localAgentHost.createRun(run);
  }

  /**
   * Stop an in-flight local run (cancels the SDK run in the child). The run's
   * streamRun rejects, so any executor awaiting it marks its node failed
   * (retryable). No-op after restart (handle gone) — reconcile handles
   * orphaned nodes.
   */
  cancelRun(runId: string): Promise<boolean> {
    return localAgentHost.cancelRun(runId);
  }

  /**
   * Read a local run's persisted state from the SDK store and reconstruct its
   * last turn. Used by reconcile after a server restart. Returns null when
   * the run can't be loaded — callers should fail the node.
   */
  async inspectSession(sessionId: string, runId: string, workspace: string): Promise<LocalSessionInspection | null> {
    return cursorAgent.inspectLocalRun(sessionId, runId, workspace);
  }

  /** Stream events of a local run to completion. */
  async streamRun(runId: string, cb: StreamCallbacks = {}): Promise<LocalRunResult> {
    const { timeoutMs } = await this.defaults();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onTimeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        // cancelRun can throw when the agent host IPC channel is already
        // closed (the child exited) — contain it, the timeout rejection below
        // is the outcome that matters
        this.cancelRun(runId).catch((e: unknown) => {
          logger.warn({ err: e, runId }, 'cancel after timeout failed');
        });
        reject(new AgentRunTimeoutError(runId, timeoutMs));
      }, timeoutMs);
    });
    try {
      const { result, agentId } = await Promise.race([localAgentHost.streamRun(runId, cb), onTimeout]);
      return {
        result,
        sessionId: agentId,
        usage: usageFromResult(result),
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  releaseRun(runId: string): void {
    localAgentHost.releaseRun(runId);
  }
}

/** Map an SDK TokenUsage into the engine's LocalUsage shape. */
function usageFromResult(result: AgentRunResult): LocalUsage | null {
  const u: TokenUsage | undefined = result.usage;
  const model = result.model?.id;
  if (!u && result.durationMs == null && !model) return null;
  return {
    inputTokens: u?.inputTokens,
    outputTokens: u?.outputTokens,
    cacheReadTokens: u?.cacheReadTokens,
    cacheWriteTokens: u?.cacheWriteTokens,
    durationMs: result.durationMs,
    model,
    raw: u,
  };
}

/**
 * Shared local agent host — process-pinned via the process-services
 * container (decision Q9): it holds live child-process handles, so it must be
 * the one instance per process that the run registry lives in. Pinned here
 * (not next to the class) because class files stay pure (target-architecture
 * §12, enforced by tests/architecture/classFilePurity.test.ts).
 */
export const localAgentHost = pinnedProcessService('localAgentHost', () => new LocalAgentHost());

/**
 * Shared local-agent service — process-pinned via the process-services
 * container (decision Q9): it drives {@link localAgentHost}'s live child
 * handles (stream/cancel/timeout), so it must be the same one instance per
 * process the run registry lives in.
 */
export const localAgent = pinnedProcessService('localAgent', () => new LocalAgentService(db));
