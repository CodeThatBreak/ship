import { testAll, testRun } from "@/tests/helpers/rawTestDb";
import { beforeAll, describe, expect, it } from "vitest";
import { assignTestDatabase, resetTestDatabase } from "../../../tests/helpers/testDatabase";

assignTestDatabase();

const { FlowChatService } = await import("./flowChatService");
const { CHAT_DECLINED } = await import("../nodes/shared/constants/chatDeclined");
import type { ChatHost } from "./types/chatHost";

type TriggerResult = import("../runtime/triggers/types/triggerGateway").TriggerResult;

const SKIP: TriggerResult = { started: false, skipped: true, reason: "skipped_duplicate_trigger" };

/**
 * FlowChatService — the chat path's own contract (step-05 carve-out): the
 * `chatRefine` claim (whose atomic fence is the step-06 gateway door), the
 * §T4 role routing (decline without a refiner), the recorded user/assistant
 * messages, and the terminal contract (advance the template edges only when
 * THIS turn lands a NEW success terminal). The end-to-end chat flows are
 * covered by the engine tests (flowEngineChatAndManual, planChatToGate,
 * sdlcHappyPath).
 */
const seedFlow = async (flowId: string): Promise<void> => {
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    `task_${flowId}`, "generic", flowId.toUpperCase(), "chat test", "open", "task", "P2",
  );
  await testRun(
    `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,now(),now())`,
    flowId, `task_${flowId}`, "t", "active",
  );
};

const makeHost = (over: Partial<ChatHost> = {}): ChatHost => ({
  defOf: async () => ({ key: "agent", capabilities: {} }) as never,
  nodeStatus: async () => "failed",
  claimTrigger: async () => ({ started: true, attemptId: "attempt_1" }) as TriggerResult,
  bg: () => {},
  ctx: async () => ({}) as never,
  advanceFrom: async () => {},
  ...over,
});

const assistantMessages = async (flowId: string): Promise<string[]> =>
  (await testAll<{ content: string }>(`SELECT content FROM messages WHERE flow_id=$1 AND role='assistant'`, flowId)).map(m => m.content);

describe("FlowChatService", () => {
  beforeAll(async () => {
    await resetTestDatabase();
  });

  it("declines a node whose def has no chat refiner and claims through chatRefine", async () => {
    const flowId = "flw_chat_1";
    await seedFlow(flowId);
    const claimed: string[] = [];
    const advanced: string[] = [];
    let bgBody: (() => Promise<void>) | undefined;
    const service = new FlowChatService(makeHost({
      claimTrigger: async (params) => {
        claimed.push(params.key);
        return { started: true, attemptId: "attempt_1" } as TriggerResult;
      },
      bg: (_flowId, _nodeKey, fn) => {
        bgBody = fn;
      },
      advanceFrom: async (_flowId, fromKey) => {
        advanced.push(fromKey);
      },
    }));
    await service.sendChat(flowId, { nodeKey: "agent", content: "hello" });
    expect(claimed).toEqual(["chatRefine"]);
    if (bgBody) await bgBody();
    expect(await assistantMessages(flowId)).toEqual([CHAT_DECLINED]);
    expect(advanced).toEqual([]);
  });

  it("returns the skip result without a background turn when the claim loses", async () => {
    const flowId = "flw_chat_4";
    await seedFlow(flowId);
    let bgCalls = 0;
    let advanced = 0;
    const service = new FlowChatService(makeHost({
      claimTrigger: async () => SKIP,
      bg: () => { bgCalls += 1; },
      advanceFrom: async () => { advanced += 1; },
    }));
    const result = await service.sendChat(flowId, { nodeKey: "agent", content: "hello" });
    expect(result).toEqual(SKIP);
    expect(bgCalls).toBe(0);
    expect(advanced).toBe(0);
  });

  it("advances the template edges when the turn lands a NEW success terminal", async () => {
    const flowId = "flw_chat_2";
    await seedFlow(flowId);
    const advanced: string[] = [];
    let bgBody: (() => Promise<void>) | undefined;
    let calls = 0;
    const service = new FlowChatService(makeHost({
      // pre-claim failed → the refine lands done
      nodeStatus: async () => (++calls === 1 ? "failed" : "done"),
      defOf: async () =>
        ({ key: "agent", capabilities: { refinable: true }, chat: async () => "x", turn: async () => "fixed" }) as never,
      bg: (_flowId, _nodeKey, fn) => {
        bgBody = fn;
      },
      advanceFrom: async (_flowId, fromKey) => {
        advanced.push(fromKey);
      },
    }));
    await service.sendChat(flowId, { nodeKey: "agent", content: "make it pass" });
    if (bgBody) await bgBody();
    expect(await assistantMessages(flowId)).toEqual(["fixed"]);
    expect(advanced).toEqual(["agent"]);
  });

  it("never re-advances an already-successful node's refine turn", async () => {
    const flowId = "flw_chat_3";
    await seedFlow(flowId);
    const advanced: string[] = [];
    let bgBody: (() => Promise<void>) | undefined;
    const service = new FlowChatService(makeHost({
      // pre-claim done → done-to-done refine must not re-advance
      nodeStatus: async () => "done",
      defOf: async () =>
        ({ key: "agent", capabilities: { refinable: true }, chat: async () => "x", turn: async () => "ok" }) as never,
      bg: (_flowId, _nodeKey, fn) => {
        bgBody = fn;
      },
      advanceFrom: async (_flowId, fromKey) => {
        advanced.push(fromKey);
      },
    }));
    await service.sendChat(flowId, { nodeKey: "agent", content: "follow-up question" });
    if (bgBody) await bgBody();
    expect(advanced).toEqual([]);
  });

  it("an ask turn answers through the Converser and never claims or advances", async () => {
    const flowId = "flw_chat_ask_1";
    await seedFlow(flowId);
    const claimed: string[] = [];
    const advanced: number[] = [];
    let bgBody: (() => Promise<void>) | undefined;
    const asked: { content: string; model?: string }[] = [];
    const service = new FlowChatService(makeHost({
      // an ask must not even READ the node status — no claim is taken
      nodeStatus: async () => {
        throw new Error("an ask turn must not read the node status");
      },
      claimTrigger: async (params) => {
        claimed.push(params.key);
        return { started: true, attemptId: "attempt_1" } as TriggerResult;
      },
      defOf: async () =>
        ({
          key: "agent",
          capabilities: { refinable: true },
          chat: async () => {
            throw new Error("an ask turn must not route through the chat refiner");
          },
          turn: async () => {
            throw new Error("an ask turn must not route through the chat refiner");
          },
          converse: async (_ctx: unknown, content: string, opts?: { model?: string }) => {
            asked.push({ content, model: opts?.model });
            return "Because the schema has no field for it.";
          },
        }) as never,
      bg: (_flowId, _nodeKey, fn) => {
        bgBody = fn;
      },
      advanceFrom: async () => { advanced.push(1); },
    }));

    const result = await service.sendChat(flowId, {
      nodeKey: "agent",
      content: "why did you pick tooltipContent?",
      model: "model-x",
      turn: "ask",
    });

    expect(result).toEqual({ started: true });
    expect(claimed).toEqual([]);
    if (bgBody) await bgBody();
    expect(asked).toEqual([{ content: "why did you pick tooltipContent?", model: "model-x" }]);
    expect(await assistantMessages(flowId)).toEqual(["Because the schema has no field for it."]);
    expect(advanced).toEqual([]);
  });

  it("an ask turn on a node with no agent still records a reply (never a silent dead end)", async () => {
    const flowId = "flw_chat_ask_2";
    await seedFlow(flowId);
    let bgBody: (() => Promise<void>) | undefined;
    const service = new FlowChatService(makeHost({
      nodeStatus: async () => {
        throw new Error("an ask turn must not read the node status");
      },
      defOf: async () => ({ key: "http", capabilities: {} }) as never,
      bg: (_flowId, _nodeKey, fn) => { bgBody = fn; },
    }));

    await service.sendChat(flowId, { nodeKey: "http", content: "hi", turn: "ask" });
    if (bgBody) await bgBody();
    expect(await assistantMessages(flowId)).toEqual([CHAT_DECLINED]);
  });

  it("a broken ask still answers: it claims nothing, so it cannot fail the node", async () => {
    const flowId = "flw_chat_ask_3";
    await seedFlow(flowId);
    let bgBody: (() => Promise<void>) | undefined;
    const advanced: number[] = [];
    const service = new FlowChatService(makeHost({
      defOf: async () =>
        ({
          key: "agent",
          capabilities: { refinable: true },
          converse: async () => {
            throw new Error("the agent session expired");
          },
        }) as never,
      bg: (_flowId, _nodeKey, fn) => { bgBody = fn; },
      advanceFrom: async () => { advanced.push(1); },
    }));

    const result = await service.sendChat(flowId, { nodeKey: "agent", content: "why?", turn: "ask" });
    expect(result).toEqual({ started: true });
    // the bg turn swallows the failure into the transcript — no throw, so the
    // BgRunner never fails the node and the developer sees why
    if (bgBody) await bgBody();
    const [reply] = await assistantMessages(flowId);
    expect(reply).toContain("I couldn't answer that");
    expect(reply).toContain("the agent session expired");
    expect(advanced).toEqual([]);
  });
});
