import 'server-only';

/** Declarative node-kind vocabularies (agent / decision / http / script / verify
 *  kinds). The zod schemas in `nodes/declarative-schemas.ts` consume these and
 *  re-export them, so its public surface is unchanged. */

// ── agent kind ────────────────────────────────────────────────────────────────

/** The agent run mode: plan = read-only judgment run; agent = repo workspace run. */
export const AGENT_MODE = {
  PLAN: 'plan',
  AGENT: 'agent',
} as const;
export type AgentMode = (typeof AGENT_MODE)[keyof typeof AGENT_MODE];
/** The closed set, for zod `z.enum` (AgentDefSchema.mode). */
export const AGENT_MODES = Object.values(AGENT_MODE) as [AgentMode, ...AgentMode[]];

/** What an agent node publishes: a markdown artifact or a validated json payload. */
export const AGENT_OUTPUT_FORMAT = {
  MARKDOWN: 'markdown',
  JSON: 'json',
} as const;
export type AgentOutputFormat = (typeof AGENT_OUTPUT_FORMAT)[keyof typeof AGENT_OUTPUT_FORMAT];
/** The closed set, for zod `z.enum` (AgentDefSchema.output). */
export const AGENT_OUTPUT_FORMATS = Object.values(AGENT_OUTPUT_FORMAT) as [AgentOutputFormat, ...AgentOutputFormat[]];

export const DECISION_SOURCES = ['expression', 'manual', 'agent'] as const;

/**
 * Keys the decision output contract always publishes itself
 * (`decisionOutputContract` in decision/schema.ts): a `pass` mapping may
 * never reuse one — evalPass merges pass fields beside these, so a colliding
 * key would be silently overwritten (T21). Rejected at save time in
 * `DecisionDefSchema`.
 */
export const DECISION_RESERVED_OUTPUT_KEYS = ['chosen', 'rationale'] as const;
export type DecisionReservedOutputKey = (typeof DECISION_RESERVED_OUTPUT_KEYS)[number];

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'] as const;

/** Default overall wall-clock deadline for one http node run (all hops). */
export const HTTP_TIMEOUT_MS_DEFAULT = 30_000;
/**
 * Upper bound for `HttpDefSchema.timeout_ms` (T20): an http node is one
 * outbound call (webhook/API), not a long-running job — 120 s is 4× the
 * default and matches the codebase's other bounded-external-operation cap
 * (`SANDBOX_EXEC_MAX_TIMEOUT_MS`). The deadline is overall across redirect
 * hops and body reads (see `lib/net/ssrfGuard.ts`), so this also bounds how
 * long a slow-drip response can hold the node.
 */
export const HTTP_TIMEOUT_MS_MAX = 120_000;

export const SCRIPT_RUNTIMES = ['shell', 'node', 'python'] as const;

// ── verify kind ───────────────────────────────────────────────────────────────

/** How the verify node reaches its verdict: command = the author's script runs
 *  inside the sandbox; agent = a verification agent run exercises the live app. */
export const VERIFY_MODE = {
  COMMAND: 'command',
  AGENT: 'agent',
} as const;
export type VerifyMode = (typeof VERIFY_MODE)[keyof typeof VERIFY_MODE];
/** The closed set, for zod `z.enum` (VerifyDefSchema.verify_mode). */
export const VERIFY_MODES = Object.values(VERIFY_MODE) as [VerifyMode, ...VerifyMode[]];
