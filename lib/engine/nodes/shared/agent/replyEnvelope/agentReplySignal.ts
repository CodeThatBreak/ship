import 'server-only';

import { REPLY_ENVELOPE_KEY } from './constants';
import { AgentReplyEnvelopeSchema, AgentReplySchema } from './schema';
import type { AgentReply, AgentReplySignalInput } from './types';

/**
 * The agent's reply SIGNAL — the sibling of `AgentOutputError`, never a
 * member of its code enum. The `AGENT_OUTPUT_ERROR` vocabulary stays exactly
 * "cannot comply"; a reply is the opposite: the agent is speaking — answering
 * the developer's question, or asking for what it needs before it can
 * proceed. This class only recognizes its own envelope; the precedence
 * between the two envelopes is decided at the caller (e.g. standardOutput
 * checks reply BEFORE the error envelope — locked decision D4).
 *
 * `reply` is the agent's reply, schema-validated here so it is always safe to
 * serialize; `response` remembers the raw response the reply came from for
 * diagnostics — public because the non-refinable mapping in
 * `AgentRunNode.execute()` (case R6) builds the standard `agent_reported`
 * failure from it and needs the raw text for the payload's
 * `response_excerpt`. `message` is the agent's free text, carried verbatim.
 *
 * There are no factory functions: consumers construct the signal directly
 * with `new AgentReplySignal({ reply, response })`.
 */

export class AgentReplySignal extends Error {
  readonly reply: AgentReply;
  /** The agent's raw response, untrimmed — kept for diagnostics, and read by
   *  the non-refinable mapping (case R6) for the error excerpt. */
  readonly response: string;

  constructor(input: AgentReplySignalInput) {
    super(input.reply.message);
    this.name = 'AgentReplySignal';
    this.reply = AgentReplySchema.parse(input.reply);
    this.response = input.response;
  }

  // ── the agent-facing half of the standard ─────────────────────────────────
  // What we accept back from the agent: the envelope it answers with when it
  // needs to reply instead of producing contract-conforming output.

  /** Recognize the reply envelope in a parsed agent response — the agent's
   *  reply, or null when the response is something else. This class only
   *  recognizes its own envelope; no cross-envelope logic lives here. */
  static reported(parsed: unknown): AgentReply | null {
    const r = AgentReplyEnvelopeSchema.safeParse(parsed);
    return r.success ? r.data[REPLY_ENVELOPE_KEY] : null;
  }
}
