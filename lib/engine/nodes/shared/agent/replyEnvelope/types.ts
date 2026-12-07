import 'server-only';

import type { z } from 'zod';
import type { AgentReplyEnvelopeSchema, AgentReplySchema } from './schema';

export type AgentReply = z.infer<typeof AgentReplySchema>;
export type AgentReplyEnvelope = z.infer<typeof AgentReplyEnvelopeSchema>;

/** What a consumer passes to `new AgentReplySignal(...)`: the reply's raw
 *  ingredients. The class validates `reply` against the schema at
 *  construction and keeps `response` verbatim for diagnostics — so callers
 *  never touch the validation themselves. */
export type AgentReplySignalInput = {
  reply: AgentReply;
  /** the agent's raw response, untrimmed */
  response: string;
};
