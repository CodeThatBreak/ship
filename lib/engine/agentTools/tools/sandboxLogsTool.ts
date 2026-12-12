import 'server-only';

import { AGENT_TOOL, AGENT_TOOL_DESCRIPTORS } from '../constants/agentTools';
import type { AgentToolAuth, AgentToolCall, AgentToolExecutor } from '../types/tools';
import { sandboxForNode } from '../utils/sandboxForNode';
import {
  SANDBOX_LOGS_CAP,
  SANDBOX_LOGS_DEFAULT_TAIL,
} from '../../runtime/sandboxes/constants/sandboxLimits';
import type { SandboxManager } from '../../runtime/sandboxes/sandboxManager';
import { sandboxManager } from '../../runtime/sandboxes/sandboxRuntime';

/**
 * `sandbox_logs` (verify-sandbox-node plan Task 3.3): the tail of the calling
 * attempt's live sandbox app stdout/stderr — the fix loop's "what is the app
 * actually printing" channel. The tail count is schema-capped at
 * `SANDBOX_LOGS_MAX_TAIL` (default `SANDBOX_LOGS_DEFAULT_TAIL`) and the
 * returned string at `SANDBOX_LOGS_CAP`.
 *
 * Security property: AgentToolService.authenticate already proved the caller's
 * attempt owns THIS node; resolving the sandbox only through `auth.nodeId`
 * means an agent can only ever reach its own node's sandbox — never another
 * node's, never another flow's.
 *
 * Must never: read logs from the host machine (the manager reaches only the
 * container through the SandboxHost port) or return an uncapped log blob.
 */
export class SandboxLogsTool implements AgentToolExecutor {
  readonly name = AGENT_TOOL.SANDBOX_LOGS;
  readonly description = AGENT_TOOL_DESCRIPTORS[AGENT_TOOL.SANDBOX_LOGS].description;

  constructor(private readonly manager: SandboxManager = sandboxManager) {}

  async execute(auth: AgentToolAuth, call: AgentToolCall): Promise<unknown> {
    await sandboxForNode(this.manager, auth);
    const logs = await this.manager.logsForNode(auth.nodeId, call.tail ?? SANDBOX_LOGS_DEFAULT_TAIL);
    return { logs: logs.slice(0, SANDBOX_LOGS_CAP) };
  }
}
