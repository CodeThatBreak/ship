import 'server-only';

import { z } from 'zod';
import { REPLY_ENVELOPE_KEY } from './constants';

/**
 * The agent's reply: free text only in v1. `looseObject` is deliberate — a
 * later structured `options` list stays backward-compatible; nothing in v1
 * parses or renders the extras.
 */
export const AgentReplySchema = z.looseObject({
  /** what the agent wants to say or ask — free text */
  message: z.string().min(1),
});

/** The envelope an agent answers with when it needs to reply instead of
 *  producing contract-conforming output. */
export const AgentReplyEnvelopeSchema = z.looseObject({
  [REPLY_ENVELOPE_KEY]: AgentReplySchema,
});
