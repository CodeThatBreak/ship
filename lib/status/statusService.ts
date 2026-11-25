import "server-only";

import { FLOW_STATUS } from "@/constants/flow";
import { RUN_MODE } from "@/constants/execution";
import { db, type Database } from "../db/app";

export type StatusSnapshot = {
  agents: {
    nodeId: string;
    flowId: string;
    taskKey: string;
    summary: string;
    node: string;
    label: string | null;
    mode: string;
    status: string;
    mrOpen: boolean;
  }[];
  agentsRunning: number;
  runsRunning: number;
  openMrs: {
    flowId: string;
    taskKey: string;
    summary: string;
    mrUrl: string;
    mrIid: number | null;
  }[];
  openMrCount: number;
  repoCount: number;
};

export class StatusService {
  constructor(private readonly database: Database) {}

  async snapshot(): Promise<StatusSnapshot> {
    // Active flows own the MR summary; only their running nodes own agent badges.
    const flows = await this.database.prisma.flow.findMany({
      where: { status: FLOW_STATUS.ACTIVE },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        executionMode: true,
        status: true,
        mrUrl: true,
        mrIid: true,
        task: { select: { key: true, summary: true } },
        nodes: {
          where: { status: FLOW_STATUS.RUNNING },
          orderBy: [{ createdAt: "asc" }, { nodeKey: "asc" }],
          select: { id: true, nodeKey: true, label: true },
        },
      },
    });

    const agents = flows.flatMap((flow) =>
      flow.nodes.map((node) => ({
        nodeId: node.id,
        flowId: flow.id,
        taskKey: flow.task.key,
        summary: flow.task.summary,
        node: node.nodeKey,
        label: node.label,
        mode: flow.executionMode,
        status: flow.status,
        mrOpen: Boolean(flow.mrUrl),
      })),
    );

    const runsRunning = await this.database.prisma.run.count({ where: { status: FLOW_STATUS.RUNNING } });
    const repoCount = await this.database.prisma.repo.count();

    const openMrs = flows.flatMap((flow) =>
      flow.mrUrl && flow.executionMode !== RUN_MODE.DRY_RUN
        ? [
            {
              flowId: flow.id,
              taskKey: flow.task.key,
              summary: flow.task.summary,
              mrUrl: flow.mrUrl,
              mrIid: flow.mrIid,
            },
          ]
        : [],
    );

    return {
      agents,
      agentsRunning: agents.length,
      runsRunning,
      openMrs,
      openMrCount: openMrs.length,
      repoCount,
    };
  }
}

/** Shared system-status service (stateless, db-injected — decision Q9, plain module const). */
export const statusService = new StatusService(db);
