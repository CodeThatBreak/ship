import 'server-only';

/** The reply envelope is the sibling of the error envelope
 *  (`outputError/`), and it covers BOTH directions of the agent↔developer
 *  conversation:
 *
 *  - the agent needs something from the developer before it can proceed — a
 *    missing detail, a clarification, a choice it should not make alone; or
 *  - the developer's latest message is a question the agent should answer
 *    without producing contract-conforming output.
 *
 *  Unlike `AGENT_OUTPUT_ERROR`, whose vocabulary is exactly "cannot comply",
 *  the reply envelope is a signal, not a failure: the agent is speaking, not
 *  giving up. Precedence between the two envelopes is decided at the caller,
 *  never here. */
/** The top-level key of the agent's reply envelope. */
export const REPLY_ENVELOPE_KEY = 'reply';

/** The reply envelope, as the agent-facing prompt spells it. */
export const AGENT_REPLY_ENVELOPE_EXAMPLE = `{"${REPLY_ENVELOPE_KEY}": {"message": "<what you want to say or ask — free text>"}}`;
