import { beforeEach, describe, expect, it, vi } from "vitest";
import { RUN_MODE } from "@/constants/execution";

const createFlow = vi.hoisted(() => vi.fn());

vi.mock("@/lib/engine/flowEngine", () => ({
  flowEngine: { create: createFlow },
}));

import { POST } from "@/app/api/flows/route";

describe("POST /api/flows start values", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createFlow.mockResolvedValue("flow-1");
  });

  it("passes the optional start-values record as the flow trigger payload", async () => {
    const startValues = { hello: "world", enabled: false, count: 0 };
    const response = await POST(
      new Request("http://localhost/api/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskId: "task-1",
          repoId: "repo-1",
          executionMode: RUN_MODE.CLOUD,
          templateId: "tpl-1",
          startValues,
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: "flow-1" });
    expect(createFlow).toHaveBeenCalledWith("task-1", "", undefined, {
      executionMode: RUN_MODE.CLOUD,
      repoId: "repo-1",
      templateId: "tpl-1",
      triggerPayload: startValues,
    });
  });
});
