'use client';
import { useState } from 'react';
import { FLOW_ACTION, FLOW_STATUS, isTerminalFlowStatus } from '@/constants/flow';
import { useNodePanel } from '../../../context';
import { PanelShell } from '../../../components/shell/PanelShell';
import { ConfigureNodeDialog } from '../../../components/node/ConfigureNodeDialog';
import { isManualStart } from '../../../components/shared/ManualRunButton';
import { isPanelVerbEligible } from '../../../utils/panelVerbCapability';
import { RUN_STEP_STATUS, VERIFY_MODE } from './constants/verify';
import { usePreviewSandboxActions } from './hooks/usePreviewSandboxActions';
import { useSandboxSnapshot } from './hooks/useSandboxSnapshot';
import { VerifyDeployment } from './components/deployment/VerifyDeployment';
import { VerifyFooter } from './components/VerifyFooter';
import { VerifyLogsSection } from './components/logs/VerifyLogsSection';
import { VerifyRunCard } from './components/runCard/VerifyRunCard';
import { VerifyVerdict } from './components/verdict/VerifyVerdict';
import { deploymentFactsOf } from './utils/deploymentFacts';
import { deployActionOf, previewLiveOf } from './utils/deployAction';
import { nodeEventsOf } from './utils/eventValues';
import { healthWindowOf } from './utils/healthWindow';
import { sandboxFactsOf } from './utils/sandboxFacts';
import { timelineStepsOf } from './utils/verifyTimeline';
import { latestProgressOf, verdictOf } from './utils/verifyArtifacts';
import { healthTimeoutMsOf, maxFixAttemptsOf, verifyModeOf } from './utils/verifyConfig';

/**
 * The verify kind's panel (§ registry over switch — one entry in the panel
 * factory): a self-sufficient run console for the Docker-sandboxed
 * verification. The live state — the deployment card (allocated image /
 * container / CPU / memory and the live app URL to verify against), the
 * stage timeline (with each stage's concrete activities), the deadline
 * countdowns, the inline container-logs section and the terminal verdict —
 * derives entirely from the node snapshot, the flow's event feed and the
 * sandbox-snapshot poll; the chat stays off for verify in both modes (the
 * engine has no chat role for the kind — the panel is the surface).
 * Deploy is preview-only (`preview_sandbox`): the sandbox comes up beside
 * the node for the user to inspect the app themselves — status, output and
 * verdict are untouched in every state; a real verification run (auto on
 * upstream finish, or `run_node` for manual-start nodes) adopts the preview
 * sandbox and owns its lifecycle from there. Derivations live in `utils/`,
 * actions in `hooks/`, sections in `components/` — this file only composes.
 */
export function VerifyView() {
  const { flow, node, action, actionAsync, actionPending, events } = useNodePanel();
  const [configuring, setConfiguring] = useState(false);

  const pending = node.status === FLOW_STATUS.PENDING;
  const running = node.status === FLOW_STATUS.RUNNING;
  const waiting = node.status === FLOW_STATUS.WAITING;
  const awaitingApproval = node.status === FLOW_STATUS.AWAITING_APPROVAL;
  const finished = isTerminalFlowStatus(node.status);
  const manualStart = isManualStart(node);
  const agentMode = verifyModeOf(node) === VERIFY_MODE.AGENT;

  // the sandbox-snapshot poll: always-on while the panel is mounted (a
  // deploy-to-inspect preview can exist beside a pending/done node, and its
  // bring-up/teardown transitions change no node status to piggyback on) —
  // shared by the deployment card (live URL, allocated limits) and the
  // inline logs section
  const snapshot = useSandboxSnapshot(flow.id, node.nodeKey, true);
  const sandbox = snapshot.data?.sandbox ?? null;

  const nodeEvents = nodeEventsOf(events, node.id);
  const steps = timelineStepsOf({ node, nodeEvents });
  const deployment = deploymentFactsOf({ node, facts: sandboxFactsOf(nodeEvents), sandbox });
  const previewLive = previewLiveOf({ running, waiting, sandboxStatus: sandbox?.status ?? null });
  const deployAction = deployActionOf({ previewLive, running, waiting, status: node.status, pending });
  const { onDeploy, onStopPreview } = usePreviewSandboxActions({
    flowId: flow.id,
    nodeKey: node.nodeKey,
    actionAsync,
  });

  // the shell-level "which step is running" answer: the timeline's one active
  // step names itself in the footer while the node runs (the engine sequences
  // worktree → sandbox → verify, so at most one step is active)
  const activeStep = steps.find(step => step.status === RUN_STEP_STATUS.ACTIVE);
  // the health wait's live window (null once the app answers) — the bring-up's
  // dominant clock, shown beside the run deadline
  const healthWindow = running ? healthWindowOf(nodeEvents, healthTimeoutMsOf(node)) : null;
  const verdict = verdictOf(node);

  const onRunVerification = () => action(FLOW_ACTION.RUN_NODE, { nodeKey: node.nodeKey });
  const openPrVisible = (flow.branches ?? []).length > 0 && isPanelVerbEligible(node.status);
  const reconfigurable = pending || node.status === FLOW_STATUS.FAILED;

  const footer = (
    <VerifyFooter
      running={running}
      awaitingApproval={awaitingApproval}
      pending={pending}
      manualStart={manualStart}
      finished={finished}
      reconfigurable={reconfigurable}
      openPrVisible={openPrVisible}
      activeStepTitle={activeStep?.title ?? null}
      actionPending={actionPending}
      nodeKey={node.nodeKey}
      action={action}
      onRunVerification={onRunVerification}
      onConfigure={() => setConfiguring(true)}
    />
  );

  return (
    <PanelShell
      node={node}
      flow={flow}
      hideRunningState
      runningLabel="Verifying…"
      runningActionLabel="Stop verification"
      footer={footer}
    >
      <p className="text-[12px] text-muted-foreground mt-0 mb-3.5">
        This node verifies the flow&apos;s work inside a Docker sandbox.{' '}
        {agentMode ? 'An agent exercises the live app.' : 'The verify command runs against the started app.'} This node
        records the verdict. What it will deploy:
      </p>
      <VerifyDeployment
        facts={deployment}
        status={sandbox?.status ?? null}
        deployAction={deployAction}
        previewLive={previewLive}
        deployPending={actionPending}
        onDeploy={onDeploy}
        onStopPreview={onStopPreview}
      />

      <VerifyRunCard
        pending={pending}
        running={running}
        progress={latestProgressOf(node)}
        healthWindow={healthWindow}
        steps={steps}
        maxFixAttempts={maxFixAttemptsOf(node)}
      />

      {/* inline logs once a sandbox row exists (a preview sandbox counts —
          its logs are the inspection surface); keyed by status so the
          default-open rule re-decides when the container comes up / goes away */}
      {(sandbox?.status != null || snapshot.isError) && (
        <VerifyLogsSection
          key={sandbox?.status ?? 'snapshot-error'}
          sandbox={sandbox}
          isPending={snapshot.isPending}
          isError={snapshot.isError}
          error={snapshot.error}
          onRetry={() => void snapshot.refetch()}
          retryDisabled={snapshot.isFetching}
          dataUpdatedAt={snapshot.dataUpdatedAt}
          live={running || waiting || previewLive}
        />
      )}

      {verdict && <VerifyVerdict node={node} verdict={verdict} />}

      {configuring && <ConfigureNodeDialog flowId={flow.id} node={node} onClose={() => setConfiguring(false)} />}
    </PanelShell>
  );
}
