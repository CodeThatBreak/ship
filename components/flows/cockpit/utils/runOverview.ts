import { FLOW_STATUS, isFailedStatus, isTerminalFlowStatus } from "@/constants/flow";
import type { FlowData, Node } from "@/types/flow";
import { RUN_STATUS_LABEL } from "../../constants/runOverview";
import { ARTIFACT_KIND } from "../../panels/artifacts/constants/artifactKinds";

export type RunStepTone = "success" | "info" | "warning" | "destructive" | "muted";

type NodeOutputSummary = {
  kind: string | undefined;
  version: number | undefined;
};

export type RunStats = {
  runCount: number;
  averageCostCents: number;
  tokens: number;
  spendCents: number;
};

const NON_OUTPUT_ARTIFACT_KINDS = new Set<string>([
  ARTIFACT_KIND.USAGE,
  ARTIFACT_KIND.TRANSCRIPT,
]);

export const nodeLabelOf = (node: Node): string =>
  node.label ?? node.templateName ?? node.nodeKey;

const outputSummaryOf = (node: Node): NodeOutputSummary => {
  const configuredOutput = node.config?.output;
  const outputArtifacts = node.artifacts.filter(
    (artifact) => !NON_OUTPUT_ARTIFACT_KINDS.has(artifact.kind),
  );
  const kind =
    typeof configuredOutput === "string" && configuredOutput.length > 0
      ? configuredOutput
      : outputArtifacts.at(-1)?.kind;
  const versionedArtifacts = kind
    ? outputArtifacts.filter((artifact) => artifact.kind === kind)
    : outputArtifacts;
  const version =
    versionedArtifacts.length > 0
      ? Math.max(...versionedArtifacts.map((artifact) => artifact.version))
      : undefined;

  return { kind, version };
};

export const nodeDetailOf = (node: Node): string => {
  const status = RUN_STATUS_LABEL[node.status] ?? node.status.replace(/_/g, " ");
  const { kind, version } = outputSummaryOf(node);
  const details = [status];
  if (version !== undefined) details.push(`v${version}`);
  if (kind) details.push(kind);
  return details.join(", ");
};

export const stepToneOf = (status: string): RunStepTone => {
  if (isTerminalFlowStatus(status)) return "success";
  if (isFailedStatus(status)) return "destructive";
  if (status === FLOW_STATUS.RUNNING || status === FLOW_STATUS.BUILDING) return "info";
  if (status === FLOW_STATUS.AWAITING_APPROVAL || status === FLOW_STATUS.WAITING) {
    return "warning";
  }
  return "muted";
};

export const buildRunStats = (flow: FlowData): RunStats => {
  const usageRuns = flow.usage?.runs ?? 0;
  const costRuns = flow.cost?.runCount ?? 0;
  const runCount = Math.max(usageRuns, costRuns);
  const usageTokens = flow.usage
    ? flow.usage.inputTokens + flow.usage.outputTokens + flow.usage.cacheTokens
    : 0;
  const tokens = usageTokens > 0 ? usageTokens : (flow.cost?.tokens ?? 0);
  const spendCents = flow.cost?.totalCents ?? flow.usage?.costCents ?? 0;

  return {
    runCount,
    averageCostCents: runCount > 0 ? spendCents / runCount : 0,
    tokens,
    spendCents,
  };
};

export const formatTokenStat = (tokens: number): string => {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, "")}M tok`;
  }
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k tok`;
  return `${Math.round(tokens).toLocaleString("en-US")} tok`;
};

export const formatCents = (cents: number): string => {
  if (cents <= 0) return "$0.00";
  if (cents < 1) return `$${(cents / 100).toFixed(4)}`;
  return `$${(cents / 100).toFixed(2)}`;
};
