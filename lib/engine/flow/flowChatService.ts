import "server-only";

import { db } from "../../db/app";
import { CHAT_TURN } from "../../../constants/chat";
import { CHAT_DECLINED } from "../nodes/shared/constants/chatDeclined";
import { nodeRoles } from "../nodes/shared/nodeRoles";
import { isNodeTerminalSuccess } from "../runtime/transitions/constants/statusSets";
import { TRIGGER_SOURCE } from "../runtime/triggers/constants/triggerSources";
import type { ChatHost } from "./types/chatHost";
import type { ChatSendArgs } from "./types/chatSendArgs";
import type { TriggerResult } from "../runtime/triggers/types/triggerGateway";

/**
 * FlowChatService — the chat paths carved out of the FlowEngine facade
 * (step 05, target-architecture §12's `flow/` focused services): a chat send
 * branches on its TURN KIND before touching any node state.
 *
 * - `refine` (the default) claims the node through the authority's `chatRefine`
 *   transition, routes the content through the §T4 role interfaces
 *   (`nodeRoles`), and declines when the node's capabilities do not opt in. A
 *   refine re-runs the agent, so its response must satisfy the node's output
 *   contract.
 * - `ask` is read-only: no claim, no status write, no output, no edge advance.
 *   It routes to the `Converser` role, whose prompt carries no contract
 *   directive and whose response goes straight to the transcript. This is what
 *   makes a question safe on a `json` node whose schema has no room for the
 *   answer.
 *
 * Both kinds record both sides of the conversation.
 *
 * Must never: write node status outside the authority's keyed transitions
 * (the `chatRefine` claim is the only write, and only a refine takes it), or
 * advance the template edges for an already-successful node — its downstream
 * already consumed the prior output, so a done → done refine never re-advances.
 */
export class FlowChatService {
  constructor(private readonly host: ChatHost) {}

  async sendChat(flowId: string, args: ChatSendArgs): Promise<TriggerResult> {
    if (args.turn === CHAT_TURN.ASK) return this.ask(flowId, args);
    return this.refine(flowId, args);
  }

  /**
   * A read-only question. It never claims the node, so it can run while the
   * node is busy and can never collide with a run — nothing it does is
   * fenced, because nothing it does is a write. The transcript record is the
   * only persistence.
   */
  private async ask(flowId: string, args: ChatSendArgs): Promise<TriggerResult> {
    const def = await this.host.defOf(flowId, args.nodeKey);
    await db.addMessage(flowId, args.nodeKey, 'user', args.content, args.thread ?? null);
    this.host.bg(flowId, null, async () => {
      const converser = nodeRoles.converserOf(def);
      const reply = !converser
        ? CHAT_DECLINED
        : await converser
            .converse(await this.host.ctx(flowId), args.content, {
              model: args.model,
              thread: args.thread ?? null,
            })
            // an ask can never fail the node (it claims nothing and is not
            // fenced), so a broken question — a dead agent session, a harness
            // error — must still ANSWER. Swallowing it here would leave the
            // transcript on the user's message forever.
            .catch((e: unknown) => `I couldn't answer that: ${e instanceof Error ? e.message : String(e)}`);
      await db.addMessage(flowId, args.nodeKey, 'assistant', reply || 'Done.', args.thread ?? null);
    });
    return { started: true };
  }

  private async refine(flowId: string, args: ChatSendArgs): Promise<TriggerResult> {
    const { nodeKey, content, model, thread } = args;
    const def = await this.host.defOf(flowId, nodeKey);
    await db.addMessage(flowId, nodeKey, 'user', content, thread ?? null);
    // the pre-claim status decides "did THIS turn land a success terminal":
    // the claim flips the node to running, so it must be read first
    const preClaimStatus = await this.host.nodeStatus(flowId, nodeKey);
    // a waiting node's durable wait clears itself: the chatRefine claim below
    // leaves `waiting` through the authority, which clears wait_until
    const wasSuccess = isNodeTerminalSuccess(preClaimStatus ?? '');
    // the claim is the duplicate fence (step 06): a concurrent turn — or any
    // running node — loses it atomically and emits the typed skip event
    const result = await this.host.claimTrigger({ flowId, nodeKey, source: TRIGGER_SOURCE.UI, key: 'chatRefine' });
    if (!result.started) return result;

    this.host.bg(
      flowId,
      nodeKey,
      async () => {
        const flowCtx = await this.host.ctx(flowId);
        const chatRefiner = nodeRoles.chatRefinerOf(def);

        const chatResponse = !chatRefiner
          ? CHAT_DECLINED
          : await chatRefiner.turn(flowCtx, content, {
              model,
              thread,
              // the claim already flipped the row to `running` — the turn
              // needs the pre-claim status for its no-apply reverts
              previousStatus: preClaimStatus,
            });

        await db.addMessage(flowId, nodeKey, 'assistant', chatResponse || 'Done.', thread);
        // a refine turn that lands the node on a NEW success terminal
        // (failed → done via feedback, a first-turn chat run) obeys the same
        // terminal contract as retryNode / runNodeManual: advance the template
        // edges so the flow never stalls behind a recovery typed in the chat
        // panel. An already-successful node's refine (done → done) never
        // re-advances — its downstream already consumed the prior output.
        if (!wasSuccess && isNodeTerminalSuccess((await this.host.nodeStatus(flowId, nodeKey)) ?? '')) {
          await this.host.advanceFrom(flowId, nodeKey);
        }
      },
    );
    return result;
  }
}
