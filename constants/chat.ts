/**
 * The two kinds of chat turn a node can receive (client-safe: imported by
 * both the engine's chat service and the chat rail).
 *
 * - `refine` — the default. The message re-runs the node's agent and its
 *   response must satisfy the node's output contract (for a `json` agent,
 *   the declared schema). A contract miss is handled by the run's normal
 *   failure path.
 * - `ask` — a read-only question about the work already done. The agent
 *   answers conversationally: no output contract, no node status change, no
 *   artifacts, no edge advance. This is the turn a developer uses when the
 *   node's schema cannot carry the answer (an explanation, a trade-off, a
 *   "why"), so a question never fails the node.
 */
export const CHAT_TURN = {
  REFINE: "refine",
  ASK: "ask",
} as const;

export type ChatTurnKind = (typeof CHAT_TURN)[keyof typeof CHAT_TURN];

export const CHAT_TURNS = Object.values(CHAT_TURN) as [ChatTurnKind, ...ChatTurnKind[]];

/** The composer's toggle copy — one label per turn kind. */
export const CHAT_TURN_LABEL = {
  [CHAT_TURN.REFINE]: "Refine",
  [CHAT_TURN.ASK]: "Ask",
} as const;

/** The toggle's per-kind explanation (the composer caption's source). */
export const CHAT_TURN_HINT = {
  [CHAT_TURN.REFINE]: "Run the agent again and publish its output",
  [CHAT_TURN.ASK]: "Ask about the work — leaves the node's output untouched",
} as const;
