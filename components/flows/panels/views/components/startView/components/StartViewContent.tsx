"use client";

import { AlertTriangle, CheckCircle2, Play, ShieldCheck } from "lucide-react";
import { NodeActionState } from "@/modules/nodeStatus/components/NodeActionState";
import { StartPublishedVariables } from "../../StartPublishedVariables";
import { START_VIEW_PHASE } from "../constants/startViewPhases";
import type { StartViewContentProps } from "../types/startViewComponents";

/** State-specific body content for the single Start View shell, branched on one phase key. */
export function StartViewContent({
  phase,
  approvalStart,
  heading,
  description,
  actions,
  onAction,
  output,
  nodeKey,
}: StartViewContentProps) {
  const failed = phase === START_VIEW_PHASE.FAILED;

  switch (phase) {
    case START_VIEW_PHASE.AWAITING:
    case START_VIEW_PHASE.FAILED:
      return (
        <NodeActionState
          icon={failed ? AlertTriangle : approvalStart ? ShieldCheck : Play}
          tone={failed ? "error" : "default"}
          heading={heading}
          description={description}
          actions={actions}
          onAction={onAction}
        />
      );
    case START_VIEW_PHASE.PUBLISHED:
      return <StartPublishedVariables output={output} nodeKey={nodeKey} />;
    case START_VIEW_PHASE.COMPLETED:
      return (
        <NodeActionState
          icon={CheckCircle2}
          tone="success"
          heading="Flow started"
          description="No values were published. Downstream steps continue without start variables."
        />
      );
    default:
      // running / waiting — PanelShell renders the notice
      return null;
  }
}
