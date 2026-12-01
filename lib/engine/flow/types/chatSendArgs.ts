import "server-only";

import type { ChatTurnKind } from "../../../../constants/chat";

/**
 * A chat send's arguments — named, so a turn kind can never be confused with
 * the content/model/thread positional triple (the shape before the `ask` turn
 * existed).
 */
export interface ChatSendArgs {
  readonly nodeKey: string;
  readonly content: string;
  readonly model?: string;
  readonly thread?: string | null;
  /** refine (default) re-runs the node under its output contract; ask answers
   *  a question read-only, with no contract and no node-state change. */
  readonly turn?: ChatTurnKind;
}
