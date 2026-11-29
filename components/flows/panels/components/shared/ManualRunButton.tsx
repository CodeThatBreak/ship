"use client";
/**
 * The manual-start node's Run affordance (node-trigger-approval-split plan
 * §6.5): a `manual` node decides its own start — while it is `pending` the
 * declarative panels (HTTP / Script / Decision) offer the Run click that
 * dispatches the generic `run_node`. The approval gate is independent: a
 * gated node shows its Approve action once the run holds.
 */
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Node } from "@/types/flow";
import { FLOW_ACTION, FLOW_STATUS, NODE_TRIGGER_TYPE } from "@/constants/flow";
import type { ActionPayload } from "../../context";

/** A pending node whose start mode is manual — the Run click starts it. */
export function isManualStart(node: Node): boolean {
  return (
    node.trigger?.type === NODE_TRIGGER_TYPE.MANUAL &&
    node.status === FLOW_STATUS.PENDING
  );
}

export function ManualRunButton({
  node,
  action,
}: {
  node: Node;
  action: (a: string, b?: ActionPayload) => void;
}) {
  if (!isManualStart(node)) return null;
  return (
    <Button onClick={() => action(FLOW_ACTION.RUN_NODE, { nodeKey: node.nodeKey })}>
      <Play size={14} /> Run
    </Button>
  );
}
