'use client';
import { useState } from 'react';
import { CheckCheck, GitMerge, Rocket, Settings2, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FLOW_ACTION, FLOW_STATUS, isTerminalFlowStatus } from '@/constants/flow';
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
import { VerifyDeployment } from './components/VerifyDeployment';
import { VerifyLogsSection } from './components/VerifyLogsSection';
import { VerifyTimeline } from './components/VerifyTimeline';
import { VerifyVerdict } from './components/VerifyVerdict';
import { VERIFY_MODE } from './constants/verify';
import { SANDBOX_HEALTH_TIMEOUT_MS_DEFAULT } from './constants/sandbox';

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
 * panel is the surface, not a second one). Any pending node can deploy on
 * demand (the shared `run_node` door — manual-start nodes need it, auto
 * nodes run when upstream steps finish; a pre-join start is typed-skipped
 * by the engine, node untouched).
 */
export function VerifyView() {
  const { flow, node, action, actionPending, events } = useNodePanel();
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

  // the sandbox-snapshot poll: on once the node has started, live-polled
  // while the container can be alive (provisioning or running rows), off
  // once the node is terminal — shared by the deployment card (live URL,
  // allocated limits) and the inline logs section
  const live = running || waiting;
  const snapshot = useSandboxSnapshot(flow.id, node.nodeKey, !pending, live);
  const sandbox = snapshot.data?.sandbox ?? null;

  const nodeEvents = nodeEventsOf(events, node.id);
  const progress = latestProgressOf(node);
  const steps = timelineStepsOf({ node, nodeEvents });
  const deployment = deploymentFactsOf({ node, facts: sandboxFactsOf(nodeEvents), sandbox });
  const manualStart = isManualStart(node);
  // every pending node gets the manual Deploy affordance (manual-start nodes
  // need it; auto nodes gain start-now) — the engine typed-skips a start
  // whose upstream joins have not finished, leaving the node intact
  const deployable = pending;
  const onDeploy = () => action(FLOW_ACTION.RUN_NODE, { nodeKey: node.nodeKey });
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
                ? 'Starts manually — Deploy brings the Docker sandbox up so you can verify the app yourself.'
                : 'Runs automatically when upstream steps finish — or Deploy now.'
              : finished
                ? 'Verification completed.'
                : ''}
      </span>
      <div className="flex-1" />
      {deployable && (
        <Button disabled={actionPending} onClick={onDeploy}>
          <Rocket size={13} /> Deploy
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
        deployable={deployable}
        deployPending={actionPending}
        onDeploy={onDeploy}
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

      {/* inline logs once a sandbox row exists; keyed by status so the
          default-open rule re-decides when the container comes up / goes away */}
      {!pending && sandbox?.status != null && (
        <VerifyLogsSection
          key={sandbox.status}
          sandbox={sandbox}
          isPending={snapshot.isPending}
          isError={snapshot.isError}
          error={snapshot.error}
          onRetry={() => void snapshot.refetch()}
          retryDisabled={snapshot.isFetching}
          dataUpdatedAt={snapshot.dataUpdatedAt}
          live={live}
        />
      )}

      {verdict && <VerifyVerdict node={node} verdict={verdict} />}

      {configuring && <ConfigureNodeDialog flowId={flow.id} node={node} onClose={() => setConfiguring(false)} />}
    </PanelShell>
  );
}
