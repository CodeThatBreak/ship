import 'server-only';

import { AGENT_TOOL, AGENT_TOOL_DESCRIPTORS } from '../constants/agentTools';
import type { AgentToolAuth, AgentToolCall, AgentToolExecutor } from '../types/tools';
import { sandboxForNode } from '../utils/sandboxForNode';
import { SANDBOX_HTTP_BODY_CAP } from '../../runtime/sandboxes/constants/sandboxLimits';
import { SandboxError } from '../../errors/sandboxError';
import type { SandboxManager } from '../../runtime/sandboxes/sandboxManager';
import { sandboxManager } from '../../runtime/sandboxes/sandboxRuntime';

/**
 * `sandbox_http` (verify-sandbox-node plan Task 3.3): one HTTP call against
 * the app running in the calling attempt's live sandbox — the fix loop's
 * "check real behavior, not assumptions" channel. The path is schema-bound to
 * start with `/`, redirects are never followed (`redirect: 'manual'` — the
 * sandboxed app is the only target, a 3xx is reported, not chased into
 * another origin), and the response body is capped at
 * `SANDBOX_HTTP_BODY_CAP`.
 *
 * Security property: AgentToolService.authenticate already proved the caller's
 * attempt owns THIS node; resolving the sandbox only through `auth.nodeId`
 * means an agent can only ever reach its own node's sandbox — never another
 * node's, never another flow's.
 *
 * Must never: call any origin but the node's own sandbox baseUrl, follow a
 * redirect out of the sandbox, or return an uncapped body.
 */
export class SandboxHttpTool implements AgentToolExecutor {
  readonly name = AGENT_TOOL.SANDBOX_HTTP;
  readonly description = AGENT_TOOL_DESCRIPTORS[AGENT_TOOL.SANDBOX_HTTP].description;

  constructor(private readonly manager: SandboxManager = sandboxManager) {}

  async execute(auth: AgentToolAuth, call: AgentToolCall): Promise<unknown> {
    const sandbox = await sandboxForNode(this.manager, auth);
    if (sandbox.baseUrl == null) {
      throw new SandboxError('not_found', `sandbox ${sandbox.id} has no base URL`);
    }
    const res = await fetch(`${sandbox.baseUrl}${call.path}`, {
      method: call.method,
      headers: call.headers,
      body: call.body ?? undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(call.timeoutMs ?? 10_000),
    });
    return {
      status: res.status,
      ok: res.status >= 200 && res.status < 400,
      body: (await res.text()).slice(0, SANDBOX_HTTP_BODY_CAP),
    };
  }
}
