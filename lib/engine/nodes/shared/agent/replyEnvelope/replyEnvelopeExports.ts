import 'server-only';

/** Public surface of the agent reply signal. Consumers construct
 *  {@link AgentReplySignal} directly — no exported factory functions. */
export { AGENT_REPLY_ENVELOPE_EXAMPLE, REPLY_ENVELOPE_KEY } from './constants';
export { AgentReplyEnvelopeSchema, AgentReplySchema } from './schema';
export type { AgentReply, AgentReplyEnvelope, AgentReplySignalInput } from './types';
export { AgentReplySignal } from './agentReplySignal';
