import { beforeEach, describe, expect, it } from "vitest";
import { FLOW_STATUS } from "@/constants/flow";
import { RUN_MODE } from "@/constants/execution";
import { assignTestDatabase, resetTestDatabase } from "../../tests/helpers/testDatabase";
import { StatusService } from "./statusService";

assignTestDatabase();

const { db } = await import("./../db/app");

type TestFlowStatus = typeof FLOW_STATUS.ACTIVE | typeof FLOW_STATUS.DONE;
type TestNodeStatus = typeof FLOW_STATUS.RUNNING | typeof FLOW_STATUS.PENDING;

const seedFlow = async ({
  flowId,
  taskId,
  status = FLOW_STATUS.ACTIVE,
  updatedAt,
  mrUrl = null,
  executionMode = RUN_MODE.CLOUD,
}: {
  flowId: string;
  taskId: string;
  status?: TestFlowStatus;
  updatedAt: Date;
  mrUrl?: string | null;
  executionMode?: string;
}) =>
  db.prisma.$transaction(async (tx) => {
    await tx.task.create({
      data: {
        id: taskId,
        type: "generic",
        key: taskId.toUpperCase(),
        summary: `Summary for ${taskId}`,
      },
    });
    return tx.flow.create({
      data: {
        id: flowId,
        taskId,
        name: flowId,
        status,
        executionMode,
        mrUrl,
        createdAt: updatedAt,
        updatedAt,
      },
    });
  });

const seedNodes = async (
  flowId: string,
  nodes: {
    id: string;
    nodeKey: string;
    status: TestNodeStatus;
    label?: string | null;
    createdAt: Date;
  }[],
) =>
  db.prisma.node.createMany({
    data: nodes.map((node) => ({
      ...node,
      flowId,
      type: node.nodeKey,
      updatedAt: node.createdAt,
    })),
  });

describe("StatusService.snapshot", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("returns zero activity for an empty database", async () => {
    const service = new StatusService(db);
    const snap = await service.snapshot();

    expect(snap.agents).toEqual([]);
    expect(snap.agentsRunning).toBe(0);
    expect(snap.runsRunning).toBe(0);
    expect(snap.openMrCount).toBe(0);
  });

  it("counts and lists every running node on active flows, not flows", async () => {
    const earlier = new Date("2026-01-01T00:00:00.000Z");
    const later = new Date("2026-01-02T00:00:00.000Z");

    await seedFlow({ flowId: "flow-a", taskId: "task-a", updatedAt: earlier });
    await seedFlow({ flowId: "flow-b", taskId: "task-b", updatedAt: later });
    await seedFlow({
      flowId: "flow-mr",
      taskId: "task-mr",
      updatedAt: earlier,
      mrUrl: "https://example.com/merge_requests/1",
    });
    await seedFlow({
      flowId: "flow-done",
      taskId: "task-done",
      status: FLOW_STATUS.DONE,
      updatedAt: later,
    });

    await seedNodes("flow-a", [
      {
        id: "node-a-plan",
        nodeKey: "plan",
        status: FLOW_STATUS.RUNNING,
        label: "Plan implementation",
        createdAt: later,
      },
      {
        id: "node-a-build",
        nodeKey: "build",
        status: FLOW_STATUS.RUNNING,
        createdAt: earlier,
      },
      {
        id: "node-a-pending",
        nodeKey: "review",
        status: FLOW_STATUS.PENDING,
        createdAt: earlier,
      },
    ]);
    await seedNodes("flow-b", [
      {
        id: "node-b-review",
        nodeKey: "review",
        status: FLOW_STATUS.RUNNING,
        createdAt: earlier,
      },
    ]);
    await seedNodes("flow-done", [
      {
        id: "node-done-build",
        nodeKey: "build",
        status: FLOW_STATUS.RUNNING,
        createdAt: earlier,
      },
    ]);

    const snap = await new StatusService(db).snapshot();

    expect(snap.agentsRunning).toBe(3);
    expect(snap.agents.map((agent) => agent.nodeId)).toEqual([
      "node-b-review",
      "node-a-build",
      "node-a-plan",
    ]);
    expect(snap.agents[2]).toMatchObject({
      flowId: "flow-a",
      taskKey: "TASK-A",
      summary: "Summary for task-a",
      node: "plan",
      label: "Plan implementation",
      mode: RUN_MODE.CLOUD,
      status: FLOW_STATUS.ACTIVE,
    });
    expect(snap.openMrCount).toBe(1);
    expect(snap.openMrs).toEqual([
      expect.objectContaining({ flowId: "flow-mr", taskKey: "TASK-MR" }),
    ]);
  });
});
