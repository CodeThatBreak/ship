"use client";
import { useState } from "react";
import { CHAT_TURN, type ChatTurnKind } from "@/constants/chat";

/**
 * The standard chat rail's turn state: which kind of turn the composer will
 * send. Refine is the default — that is the existing behavior, and it is
 * what a node's composer means when the developer does not pick otherwise.
 *
 * An ask is only offered once the node has published something to ask ABOUT:
 * before the first run there is no agent, so the rail hides the switch and
 * `turn` stays a refine (the first message is the prompt body).
 */
export function useChatTurn(hasAgent: boolean): {
  turn: ChatTurnKind;
  setTurn: (turn: ChatTurnKind) => void;
  onTurnChange?: (turn: ChatTurnKind) => void;
} {
  const [turn, setTurn] = useState<ChatTurnKind>(CHAT_TURN.REFINE);
  // a node that loses its agent (reset) cannot be asked anything — fall back
  // to the refine turn instead of leaving the composer on a dead option
  if (!hasAgent) {
    return { turn: CHAT_TURN.REFINE, setTurn };
  }
  return { turn, setTurn, onTurnChange: setTurn };
}
