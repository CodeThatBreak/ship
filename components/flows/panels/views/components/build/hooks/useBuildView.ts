"use client";

import type { FeedEvent } from "@/components/chat/timeline";
import type { FlowData, Node } from "@/types/flow";
import { FLOW_ACTION, FLOW_STATUS } from "@/constants/flow";
import { FLOW_EVENT_TYPE } from "@/constants/events";
import { ARTIFACT_KIND } from "../../../../artifacts/constants/artifactKinds";
import type { BuildViewModel } from "../types/buildViewModel";

/** All derived state behind the single-build footer and its tab contents. */
export function useBuildView(
  flow: FlowData,
  node: Node,
  action: (action: string, payload?: Record<string, unknown>) => void,
  events: FeedEvent[],
): BuildViewModel {
  const latest = node.artifacts.filter((artifact) => artifact.kind === ARTIFACT_KIND.DIFF).at(-1);
  const canApprove = node.status === FLOW_STATUS.AWAITING_APPROVAL;
  const creatingMr = node.status === FLOW_STATUS.APPROVED && !flow.mrUrl;

  const mrError = (() => {
    if (!canApprove) return null;
    for (let index = events.length - 1; index >= 0; index--) {
      const event = events[index];
      if (event.type === FLOW_EVENT_TYPE.MR_FAILED) {
        const branchName = event.data?.branchName;
        if (branchName == null || branchName === "") {
          return typeof event.message === "string" ? event.message : null;
        }
        continue;
      }
      if (event.type === FLOW_EVENT_TYPE.LIFECYCLE || event.type === FLOW_EVENT_TYPE.ERROR) return null;
    }
    return null;
  })();

  const approve = () => action(FLOW_ACTION.APPROVE_BUILD);

  return {
    latest,
    canApprove,
    creatingMr,
    mrError,
    approve,
  };
}
