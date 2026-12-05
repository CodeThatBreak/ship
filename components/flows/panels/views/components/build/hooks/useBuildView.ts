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
  // MR creation is running while the node is held post-acceptance
  // (`approved`) OR — the approval-off automatic path — while the node rests
  // at `done` with no MR yet (the engine dispatches mr_create from
  // afterSuccess; node-trigger-approval-split plan §4.2)
  const creatingMr =
    !flow.mrUrl &&
    (node.status === FLOW_STATUS.APPROVED || node.status === FLOW_STATUS.DONE);
  // a failed node has no approval affordance — the MR failure (or the run
  // failure) is the failure notice's Retry (plan §4.3)
  const failed = node.status === FLOW_STATUS.FAILED;
  // pending and never-run: nothing started this build yet (no output, no diff
  // artifact) — the footer offers the Start build dialog and the levers
  // empty state (build-standalone-flows.md G1/G2). The plan → build edge may
  // still win on its own; the affordance is the legitimate manual override.
  const canStartBuild =
    node.status === FLOW_STATUS.PENDING && !node.output && !latest;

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

  // the generic node approval (the build's "Accept & create MR" affordance) —
  // dispatched with the build node's key
  const approve = () => action(FLOW_ACTION.APPROVE_NODE, { nodeKey: node.nodeKey });

  return {
    latest,
    canApprove,
    creatingMr,
    failed,
    canStartBuild,
    mrError,
    approve,
  };
}
