import 'server-only';

import { AGENT_ERROR_ENVELOPE_EXAMPLE, AGENT_ERROR_ENVELOPE_KEY, type AgentOutputErrorCode } from './constants';
import { AGENT_REPLY_ENVELOPE_EXAMPLE } from '../replyEnvelope/replyEnvelopeExports';
import { AgentErrorEnvelopeSchema, AgentOutputErrorDetailSchema } from './schema';
import type { AgentOutputErrorDetail, AgentOutputErrorInput, AgentReportedError } from './types';
import { responseExcerpt } from './utils/responseExcerpt';

/**
 * The standard error for agent output-contract failures: a node whose declared
 * output format (e.g. `output: json` + an output schema) is not satisfied by
 * the agent's response fails loudly with this one payload shape.
 *
 * `message` is the human text the flow feed already renders; `detail` is the
 * validated structured payload (error code, the per-path schema violations,
 * and the head of the raw response so a developer can see what actually came
 * back). The class is what nodes throw so engine catch sites can branch on it
 * and forward `detail` (e.g. as error-event data) without parsing `message`.
 *
 * There are no factory functions: consumers construct the error directly with
 * `new AgentOutputError({ code, label, message, issues, response, reported? })`.
 */

export class AgentOutputError extends Error {
  readonly code: AgentOutputErrorCode;
  /** The standard detail — schema-validated here, so it is always safe to
   *  serialize into event data / diagnostics as-is. */
  readonly detail: AgentOutputErrorDetail;

  constructor(input: AgentOutputErrorInput) {
    super(input.message);
    this.name = 'AgentOutputError';
    this.code = input.code;
    this.detail = AgentOutputErrorDetailSchema.parse({
      code: input.code,
      label: input.label,
      message: input.message,
      issues: input.issues,
      ...(input.reported != null ? { reported: input.reported } : {}),
      response_excerpt: responseExcerpt(input.response),
    });
  }

  // ── the agent-facing half of the standard ─────────────────────────────────
  // Two directions: what we tell the agent (the prompt directive carrying the
  // schema, the reply envelope, and the error envelope), and what we accept
  // back from it (the envelope it answers with — a reply or a cannot-comply
  // self-report).

  /**
   * The response-format directive json-output agent prompts are appended with:
   * the schema the response must satisfy, the reply envelope — the agent's
   * bidirectional escape hatch for needing something from the developer (a
   * missing detail, a clarification, a choice it should not make alone) or
   * for answering the developer's question instead of producing contract
   * output — and, narrowed to genuine impossibility, the error envelope.
   * The reply instruction precedes the error instruction: asking and
   * answering are the common cases; giving up is the narrow one. The error
   * clause covers only "the task itself cannot be achieved — the request is
   * impossible or contradicts itself", not mere missing input or ambiguity
   * (those belong in the reply envelope now).
   *
   * `shape` names the top-level JSON shape the contract expects — `"object"`
   * (the default; every existing call site) or `"array"` (the review comment
   * list). Only the "one JSON …" noun changes for array contracts; the
   * schema block and both envelope instructions are identical for both. When
   * `outputSchema` is null the schema line is dropped and the numbering
   * compacts (reply = item 2, error = item 3).
   *
   * The directive's bytes are pinned by tests that compare against
   * `directive()` itself (e.g. `generatedDirectives.test.ts`,
   * `planPrompt.test.ts`): changing the copy here intentionally shifts every
   * generated prompt, and those tests keep pinning the byte-identity rather
   * than holding independent frozen strings.
   */
  static directive(outputSchema: unknown, shape: 'object' | 'array' = 'object'): string {
    const noun = shape === 'array' ? 'array' : 'object';
    const schemaBlock =
      outputSchema == null
        ? ''
        : `\n  2. It must satisfy this JSON Schema:\n${JSON.stringify(outputSchema, null, 2).replace(/^/gm, '     ')}\n`;
    // with no schema block the numbering compacts: reply = item 2, error = 3
    const replyNumber = outputSchema == null ? 2 : 3;
    const errorNumber = outputSchema == null ? 3 : 4;
    return (
      `RESPONSE FORMAT\n` +
      `  1. Your entire response must be exactly one JSON ${noun} — no prose before or after.\n` +
      schemaBlock +
      `  ${replyNumber}. If you can complete the task but need something from the developer first — a missing detail, a clarification, or a choice you should not make alone — or the developer's latest message is a question about your work rather than a change request, respond instead with this reply envelope, exactly:\n` +
      `     ${AGENT_REPLY_ENVELOPE_EXAMPLE}\n` +
      `  ${errorNumber}. Only if the task itself cannot be achieved — the request is impossible or contradicts itself — respond with the error envelope instead:\n` +
      `     ${AGENT_ERROR_ENVELOPE_EXAMPLE}\n`
    );
  }

  /** Recognize the standard error envelope in a parsed agent response — the
   *  agent's self-report, or null when the response is a real output. */
  static reported(parsed: unknown): AgentReportedError | null {
    const r = AgentErrorEnvelopeSchema.safeParse(parsed);
    return r.success ? r.data[AGENT_ERROR_ENVELOPE_KEY] : null;
  }
}
