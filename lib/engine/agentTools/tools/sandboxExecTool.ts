import 'server-only';

import { ValidationError } from '../../../errors';
import { AGENT_TOOL, AGENT_TOOL_DESCRIPTORS } from '../constants/agentTools';
import type { AgentToolAuth, AgentToolCall, AgentToolExecutor } from '../types/tools';
import { sandboxForNode } from '../utils/sandboxForNode';
import { SANDBOX_EXEC_OUTPUT_CAP } from '../../runtime/sandboxes/constants/sandboxLimits';
import type { SandboxManager } from '../../runtime/sandboxes/sandboxManager';
import { sandboxManager } from '../../runtime/sandboxes/sandboxRuntime';

/**
 * `sandbox_exec` (verify-sandbox-node plan Task 3.3): one shell command inside
 * the calling attempt's live sandbox — the verify fix loop's reproduce /
 * inspect / re-check channel. The command runs as `sh -lc` in the container's
 * /workspace (the flow's worktree) and both output streams are capped at
 * `SANDBOX_EXEC_OUTPUT_CAP` so one chatty command cannot flood the agent
 * exchange.
 *
 * Security property: AgentToolService.authenticate already proved the caller's
 * attempt owns THIS node; resolving the sandbox only through `auth.nodeId`
 * means an agent can only ever reach its own node's sandbox — never another
 * node's, never another flow's.
 *
 * Must never: exec on the host machine (the manager reaches only the
 * container through the SandboxHost port), run a command the schema did not
 * bound, or return uncapped output.
 */
export class SandboxExecTool implements AgentToolExecutor {
  readonly name = AGENT_TOOL.SANDBOX_EXEC;
  readonly description = AGENT_TOOL_DESCRIPTORS[AGENT_TOOL.SANDBOX_EXEC].description;

  constructor(private readonly manager: SandboxManager = sandboxManager) {}

  async execute(auth: AgentToolAuth, call: AgentToolCall): Promise<unknown> {
    await sandboxForNode(this.manager, auth);
    if (call.command == null) {
      throw new ValidationError('sandbox_exec requires a command');
    }
    const result = await this.manager.execInNode({
      nodeId: auth.nodeId,
      command: ['sh', '-lc', call.command],
      opts: { timeoutMs: call.timeoutMs },
    });
    return {
      exitCode: result.exitCode,
      stdout: result.stdout.slice(0, SANDBOX_EXEC_OUTPUT_CAP),
      stderr: result.stderr.slice(0, SANDBOX_EXEC_OUTPUT_CAP),
      timedOut: result.timedOut,
    };
  }
}
