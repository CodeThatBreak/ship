// @vitest-environment jsdom

import "@/tests/setupDom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";

import { usePlanAction } from "@/components/flows/components/plan/hooks/usePlanAction";
import { ACTION_TYPES } from "@/components/flows/components/plan/constants/action";

vi.mock("@/hooks/fetchJson", () => ({
  postJson: vi.fn().mockResolvedValue({}),
  errorMessageOf: vi.fn(),
  errorCodeOf: vi.fn(),
}));

const { postJson } = await import("@/hooks/fetchJson");

const wrapper = ({ children }: { children: React.ReactNode }) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return createElement(QueryClientProvider, { client: queryClient }, children);
};

describe("usePlanAction — the plan panel's action dispatch", () => {
  beforeEach(() => {
    vi.mocked(postJson).mockClear();
  });

  it("the plan's Approve dispatches the generic approve_node with the plan node's key", async () => {
    const { result } = renderHook(() => usePlanAction("flow-1"), { wrapper });

    act(() => {
      result.current.onAction({ type: ACTION_TYPES.APPROVE, payload: { nodeKey: "plan" } });
    });

    await waitFor(() =>
      expect(vi.mocked(postJson)).toHaveBeenCalledWith(
        "/api/flows/flow-1/action",
        JSON.stringify({ action: ACTION_TYPES.APPROVE, nodeKey: "plan" }),
      ),
    );
  });

  it("keeps the checklist and retry actions on the same flow-action mutation", async () => {
    const { result } = renderHook(() => usePlanAction("flow-1"), { wrapper });

    act(() => {
      result.current.onAction({ type: ACTION_TYPES.RETRY_AGENT, payload: { nodeKey: "plan" } });
    });

    await waitFor(() =>
      expect(vi.mocked(postJson)).toHaveBeenCalledWith(
        "/api/flows/flow-1/action",
        JSON.stringify({ action: ACTION_TYPES.RETRY_AGENT, nodeKey: "plan" }),
      ),
    );
  });

  it("a version selection stays local and does not hit the flow action route", () => {
    const { result } = renderHook(() => usePlanAction("flow-1"), { wrapper });

    act(() => {
      result.current.onAction({ type: ACTION_TYPES.SELECT_VERSION, payload: { id: "art_2" } });
    });

    expect(vi.mocked(postJson)).not.toHaveBeenCalled();
    expect(result.current.state.selectedId).toBe("art_2");
  });
});
