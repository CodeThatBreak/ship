import 'server-only';

import { cursorAgent } from '../cursorSdk';
import { cursorClient } from './client';
import { cursorCredentials } from './credentials';
import { CURSOR_LIST_DISCOUNT, CURSOR_RATE_OVERRIDES } from './pricing';
import type {
  AgentPort,
  AgentRunHandle,
  AgentRunResult,
  AgentRunUsage,
  AgentStartSpec,
  AgentStarted,
  AgentStreamCallbacks,
  AgentStreamOutcome,
  CatalogModel,
} from '../../engine/ports/agentPort';
/**
 * Cloud agent port: wraps the Cursor cloud client (durable run handles —
 * agent id + run id survive restarts, so runs re-attach and bill usage).
 */
export class CursorCloudAgentPort implements AgentPort {
  readonly kind = 'cursor-cloud';
  readonly label = 'Cursor cloud';
  readonly execMode = 'cloud' as const;
  readonly harness = 'cursor';
  readonly fallbackModels: readonly string[] = [];
  readonly listDiscount = CURSOR_LIST_DISCOUNT;
  readonly rateOverrides = CURSOR_RATE_OVERRIDES;

  async start(spec: AgentStartSpec): Promise<AgentStarted> {
    // Follow-up runs carry the runner-resolved model (per-run pick → settings
    // default); an unset model leaves the agent's own model in place.
    if (spec.followUpOn) {
      const r = await cursorClient.followUp(spec.followUpOn, spec.prompt, spec.mode, spec.model ?? undefined);
      return { agentId: spec.followUpOn, runId: r.run.id as string };
    }
    // spec.settingSources is intentionally NOT forwarded: per the SDK, cloud
    // agents always load project/team/plugins layers plus the MCP servers
    // configured on cursor.com/agents — `settingSources` is local-runtime only.
    const created = await cursorClient.createAgent({
      prompt: spec.prompt,
      mode: spec.mode,
      repos: spec.repos,
      autoCreatePR: spec.autoCreatePR ?? false,
      name: spec.name,
      customSubagents: spec.customSubagents,
      model: spec.model ?? undefined,
      // step 08: the agent-tools capability token rides the run environment
      envVars: spec.env,
    });
    return { agentId: created.agent.id as string, runId: created.run.id as string };
  }

  async stream(handle: AgentRunHandle, callbacks: AgentStreamCallbacks = {}): Promise<AgentStreamOutcome> {
    const agentId = handle.agentId ?? '';
    const result: AgentRunResult = await cursorClient.streamRun(agentId, handle.runId, callbacks);
    return { result };
  }

  getRun(handle: AgentRunHandle) {
    return cursorClient.getRun(handle.agentId ?? '', handle.runId);
  }

  async cancel(handle: AgentRunHandle): Promise<boolean> {
    return cursorClient.cancelRun(handle.agentId ?? '', handle.runId);
  }

  hasActiveRun(runId: string): boolean {
    return cursorAgent.hasActiveRun(runId);
  }

  releaseActiveRun(runId: string): void {
    cursorAgent.releaseRun(runId);
  }

  async getUsage(handle: AgentRunHandle): Promise<AgentRunUsage | null> {
    const u = await cursorClient.getRunUsage(handle.agentId ?? '', handle.runId);
    if (!u) return null;
    return {
      inputTokens: u.inputTokens,
      outputTokens: u.outputTokens,
      cacheReadTokens: u.cacheReadTokens,
      cacheWriteTokens: u.cacheWriteTokens,
      totalTokens: u.totalTokens,
      reasoningTokens: u.reasoningTokens,
      cost: u.cost,
    } satisfies AgentRunUsage;
  }

  async inspectSession(): Promise<null> {
    return null; // durable cloud handles — recovery re-attaches via stream(), not sessions
  }

  listCatalog(): Promise<CatalogModel[] | null> {
    return cursorAgent.listCatalog();
  }

  async status(): Promise<{ configured: boolean; detail?: string }> {
    const configured = await cursorCredentials.isStored();
    return {
      configured,
      detail: configured ? undefined : 'Cursor API key is not set. Add it in Settings, then Integrations, then Harness',
    };
  }
}
