'use client';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCheck, GitMerge, Play, Settings2, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FLOW_ACTION, FLOW_STATUS, isTerminalFlowStatus } from '@/constants/flow';
import { queryKeys } from '@/constants/queryKeys';
import { useNodePanel } from '../../../context';
import { PanelShell } from '../../../components/shell/PanelShell';
import { ConfigureNodeDialog } from '../../../components/node/ConfigureNodeDialog';
import { isManualStart } from '../../../components/shared/ManualRunButton';
import { isPanelVerbEligible } from '../../../utils/panelVerbCapability';
import {
  deploymentFactsOf,
  healthWindowOf,
  latestProgressOf,
  maxFixAttemptsOf,
  nodeEventsOf,
  sandboxFactsOf,
  verdictOf,
  verifyModeOf,
} from './utils/verifyRun';
import { timelineStepsOf } from './utils/verifyTimeline';
import { useSandboxSnapshot } from './hooks/useSandboxSnapshot';
import { VerifyCountdown } from './components/VerifyCountdown';
import { VerifyDeployment, type DeployAction } from './components/VerifyDeployment';
import { VerifyLogsSection } from './components/VerifyLogsSection';
import { VerifyTimeline } from './components/VerifyTimeline';
import { VerifyVerdict } from './components/VerifyVerdict';
import { VERIFY_MODE } from './constants/verify';
import { SANDBOX_HEALTH_TIMEOUT_MS_DEFAULT, SANDBOX_STATUS } from './constants/sandbox';

/**
 * The verify kind's panel (§ registry over switch — one entry in the panel
 * factory): a self-sufficient run console for the Docker-sandboxed
 * verification. The live state — the deployment card (allocated image /
 * container / CPU / memory and the live app URL to verify against), the
 * stage timeline (with each stage's concrete activities: commands,
 * container, health target, attempts, agent tool calls, fix markers), the
 * deadline countdowns (the health wait's budget beside the run deadline),
 * the inline container-logs section and the terminal verdict — derives
 * entirely from the node snapshot, the flow's event feed (the same stream
 * the chat rail polls) and the sandbox-snapshot poll; the chat stays off
 * for verify in both modes (the engine has no chat role for the kind — the
 * panel is the surface, not a second one). Deploy is preview-only (the
 * `preview_sandbox` door): the sandbox comes up beside the node for the
 * user to inspect the app themselves — status, output and verdict are
 * untouched in every state; a real verification run (auto on upstream
 * finish, or `run_node` for manual-start nodes) adopts the preview sandbox
 * and owns its lifecycle from there.
 */
export function VerifyView() {
  const { flow, node, action, actionAsync, actionPending, events } = useNodePanel();
  const queryClient = useQueryClient();
  const [configuring, setConfiguring] = useState(false);

  const mode = verifyModeOf(node);
  const maxFixAttempts = maxFixAttemptsOf(node);
  const verdict = verdictOf(node);
  const agentMode = mode === VERIFY_MODE.AGENT;

  const pending = node.status === FLOW_STATUS.PENDING;
  const running = node.status === FLOW_STATUS.RUNNING;
  const awaitingApproval = node.status === FLOW_STATUS.AWAITING_APPROVAL;
  const waiting = node.status === FLOW_STATUS.WAITING;
  const finished = isTerminalFlowStatus(node.status);
  const reconfigurable = pending || node.status === FLOW_STATUS.FAILED;
  const branches = flow.branches ?? [];
  const openPrVisible = branches.length > 0 && isPanelVerbEligible(node.status);
  const cfg = (node.config ?? {}) as Record<string, unknown>;
  const timeoutMs = typeof cfg.timeout_ms === 'number' ? cfg.timeout_ms : null;
  // the health budget the engine enforces (the schema default when the config
  // snapshot omits the key) — the bring-up's dominant clock
  const healthTimeoutMs =
    typeof cfg.health_timeout_ms === 'number' ? cfg.health_timeout_ms : SANDBOX_HEALTH_TIMEOUT_MS_DEFAULT;

  // the sandbox-snapshot poll: always-on while the panel is mounted (a
  // deploy-to-inspect preview can exist beside a pending/done node, and its
  // bring-up/teardown transitions change no node status to piggyback on) —
  // shared by the deployment card (live URL, allocated limits) and the
  // inline logs section
  const live = running || waiting;
  const snapshot = useSandboxSnapshot(flow.id, node.nodeKey, true);
  const sandbox = snapshot.data?.sandbox ?? null;

  const nodeEvents = nodeEventsOf(events, node.id);
  const progress = latestProgressOf(node);
  const steps = timelineStepsOf({ node, nodeEvents });
  const deployment = deploymentFactsOf({ node, facts: sandboxFactsOf(nodeEvents), sandbox });
  const manualStart = isManualStart(node);
  // Deploy is a PREVIEW (sandbox up to inspect, node status/verdict
  // untouched) — available whenever no run owns the sandbox; the engine
  // typed-skips a pre-join preview. `previewLive` = a preview (or run)
  // sandbox is provisioning/running beside a non-running node: the card's
  // Stop-preview affordance owns it then. Run verification stays the real
  // run (`run_node`, manual-start nodes — footer).
  const previewLive =
    !running &&
    !waiting &&
    (sandbox?.status === SANDBOX_STATUS.PROVISIONING || sandbox?.status === SANDBOX_STATUS.RUNNING);
  const deployAction: DeployAction | null =
    previewLive || running || waiting || node.status === FLOW_STATUS.SKIPPED
      ? null
      : {
          label: 'Deploy',
          hint: pending
            ? 'Preview only — brings the app up to inspect; verification still runs separately.'
            : 'Preview only — the recorded verdict stays as-is.',
        };
  // preview actions invalidate the sandbox snapshot on success so the card
  // reflects provisioning/teardown immediately (the 3s poll is the backstop);
  // failures surface on the panel's actionError — nothing to do here
  const refreshSandbox = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.flows.sandbox(flow.id, node.nodeKey) });
  const onDeploy = async () => {
    try {
      await actionAsync(FLOW_ACTION.PREVIEW_SANDBOX, { nodeKey: node.nodeKey });
      await refreshSandbox();
    } catch {
      // surfaced on actionError by the panel mutation
    }
  };
  const onStopPreview = async () => {
    try {
      await actionAsync(FLOW_ACTION.TEARDOWN_SANDBOX, { nodeKey: node.nodeKey });
      await refreshSandbox();
    } catch {
      // surfaced on actionError by the panel mutation
    }
  };
  const onRunVerification = () => action(FLOW_ACTION.RUN_NODE, { nodeKey: node.nodeKey });
  // the shell-level "which step is running" answer: the timeline's one active
  // step names itself in the footer while the node runs (the engine sequences
  // worktree → sandbox → verify, so at most one step is active)
  const activeStep = steps.find(s => s.status === 'active');
  // the health wait's live window (null once the app answers) — the bring-up's
  // dominant clock, shown beside the run deadline
  const healthWindow = running ? healthWindowOf(nodeEvents, healthTimeoutMs) : null;

  const footer = (
    <>
      <span className="text-xs text-muted-foreground">
        {running
          ? `${activeStep ? `${activeStep.title} running — ` : ''}Stop cancels the run and tears the container down.`
          : awaitingApproval
            ? 'Verification is ready. Approve it to activate the next steps.'
            : pending
              ? manualStart
                ? 'Starts manually — Run verification when ready, or Deploy to inspect the app first.'
                : 'Runs automatically when upstream steps finish — or Deploy to inspect the app now.'
              : finished
                ? 'Verification completed. Deploy previews the app without changing the verdict.'
                : ''}
      </span>
      <div className="flex-1" />
      {manualStart && (
        <Button disabled={actionPending} onClick={onRunVerification}>
          <Play size={13} /> Run verification
        </Button>
      )}
      {reconfigurable && (
        <Button variant="outline" onClick={() => setConfiguring(true)}>
          <Settings2 size={13} /> Configure
        </Button>
      )}
      {openPrVisible && (
        <Button variant="outline" onClick={() => action(FLOW_ACTION.CREATE_CHANGE_REQUEST, { nodeKey: node.nodeKey })}>
          <GitMerge size={13} /> Open PR
        </Button>
      )}
      {awaitingApproval && (
        <Button onClick={() => action(FLOW_ACTION.APPROVE_NODE, { nodeKey: node.nodeKey })}>
          <CheckCheck size={14} /> Approve
        </Button>
      )}
      {running && (
        <Button
          variant="outline"
          disabled={actionPending}
          onClick={() => action(FLOW_ACTION.CANCEL, { nodeKey: node.nodeKey })}
        >
          <Square size={12} /> Stop
        </Button>
      )}
    </>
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
      {pending && (
        <p className="text-[12px] text-muted-foreground mt-0 mb-3.5">
          This node verifies the flow&apos;s work inside a Docker sandbox —{' '}
          {agentMode ? 'an agent exercises the live app' : 'the verify command runs against the started app'} — and
          records the verdict. What it will deploy:
        </p>
      )}
      <VerifyDeployment
        facts={deployment}
        status={sandbox?.status ?? null}
        deployAction={deployAction}
        previewLive={previewLive}
        deployPending={actionPending}
        onDeploy={onDeploy}
        onStopPreview={onStopPreview}
      />

      {!pending && (
        <Card className="p-3.5 mb-3.5">
          {running && (progress?.deadlineAt != null || healthWindow != null) && (
            <div className="mb-3 pb-3 border-b border-border/60 flex flex-col gap-1.5">
              {/* the health wait's budget — the dominant clock while the app
                  boots or re-probes (it can expire long before the run does) */}
              {healthWindow != null && (
                <VerifyCountdown
                  label="health budget"
                  deadlineAt={healthWindow.deadlineAt}
                  windowMs={healthTimeoutMs}
                />
              )}
              {/* the run's durable deadline (the whole-run timeout_ms) */}
              {progress?.deadlineAt != null && (
                <VerifyCountdown deadlineAt={progress.deadlineAt} windowMs={timeoutMs} />
              )}
            </div>
          )}
          <VerifyTimeline steps={steps} />
          {maxFixAttempts > 0 && (
            <p className="mt-3 pt-2 border-t border-border/60 text-[11px] text-muted-foreground m-0">
              fix budget: {progress?.fixes ?? 0}/{maxFixAttempts} used — each failed verification spends one fix run
            </p>
          )}
        </Card>
      )}

      {/* inline logs once a sandbox row exists (a preview sandbox counts —
          its logs are the inspection surface); keyed by status so the
          default-open rule re-decides when the container comes up / goes away */}
      {sandbox?.status != null && (
        <VerifyLogsSection
          key={sandbox.status}
          sandbox={sandbox}
          isPending={snapshot.isPending}
          isError={snapshot.isError}
          error={snapshot.error}
          onRetry={() => void snapshot.refetch()}
          retryDisabled={snapshot.isFetching}
          dataUpdatedAt={snapshot.dataUpdatedAt}
          live={live || previewLive}
        />
      )}

      {verdict && <VerifyVerdict node={node} verdict={verdict} />}

      {configuring && <ConfigureNodeDialog flowId={flow.id} node={node} onClose={() => setConfiguring(false)} />}
    </PanelShell>
  );
}
