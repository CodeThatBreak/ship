import 'server-only';

import { z } from 'zod';
import { AGENT_TOOL } from '../constants/agentTools';
import { HTTP_METHODS } from '../../constants/declarative';
import {
  SANDBOX_EXEC_MAX_TIMEOUT_MS,
  SANDBOX_HTTP_MAX_TIMEOUT_MS,
  SANDBOX_LOGS_DEFAULT_TAIL,
  SANDBOX_LOGS_MAX_TAIL,
} from '../../runtime/sandboxes/constants/sandboxLimits';

/**
 * The agent-tools request body (step 08): a discriminated union on `tool` —
 * the boundary validation the route hands to the service. Payloads are the
 * engine-owned shapes, so the schemas live with the feature (§12).
 */
export const agentToolCallSchema = z.discriminatedUnion('tool', [
  z.object({ tool: z.literal(AGENT_TOOL.READ_FLOW_STATE) }),
  z.object({
    tool: z.literal(AGENT_TOOL.CLAIM_CHECKLIST_PROGRESS),
    stepIds: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    tool: z.literal(AGENT_TOOL.REPORT_FAILURE),
    reason: z.string().min(1).max(2000),
    detail: z.string().max(8000).optional(),
  }),
  z.object({
    tool: z.literal(AGENT_TOOL.CREATE_CHANGE_REQUEST),
    /** optional override naming an established branch fact; absent = the
     *  flow's latest branch fact (the verb's own default) */
    branchName: z.string().min(1).optional(),
  }),
  z.object({
    tool: z.literal(AGENT_TOOL.SANDBOX_EXEC),
    command: z.string().min(1).max(4000),
    timeoutMs: z.number().int().positive().max(SANDBOX_EXEC_MAX_TIMEOUT_MS).optional(),
  }),
  z.object({
    tool: z.literal(AGENT_TOOL.SANDBOX_LOGS),
    tail: z.number().int().min(1).max(SANDBOX_LOGS_MAX_TAIL).default(SANDBOX_LOGS_DEFAULT_TAIL),
  }),
  z.object({
    tool: z.literal(AGENT_TOOL.SANDBOX_HTTP),
    method: z.enum(HTTP_METHODS).default('GET'),
    path: z.string().regex(/^\//, 'path must start with /'),
    headers: z.record(z.string(), z.string()).default({}),
    body: z.string().max(32_000).nullable().default(null),
    timeoutMs: z.number().int().positive().max(SANDBOX_HTTP_MAX_TIMEOUT_MS).optional(),
  }),
]);

export type AgentToolCallPayload = z.infer<typeof agentToolCallSchema>;
