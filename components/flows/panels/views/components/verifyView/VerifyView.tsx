'use client';
import { useState } from 'react';
import { CheckCheck, Container, GitMerge, ScrollText, Settings2, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyHint } from '@/components/shared/EmptyHint';
import { FLOW_ACTION, FLOW_STATUS, isTerminalFlowStatus } from '@/constants/flow';
import { useNodePanel } from '../../../context';
import { PanelShell } from '../../../components/shell/PanelShell';
import { ConfigureNodeDialog } from '../../../components/node/ConfigureNodeDialog';
import { isPanelVerbEligible } from '../../../utils/panelVerbCapability';
import {
  healthWindowOf,
  latestProgressOf,
  maxFixAttemptsOf,
  nodeEventsOf,
  verdictOf,
  verifyModeOf,
} from './utils/verifyRun';
import { timelineStepsOf } from './utils/verifyTimeline';
import type { LiveLogsState } from '@/components/flows/panels/components/activityRow/types/activityRow';
import { useSandboxSnapshot } from './hooks/useSandboxSnapshot';
import { VerifyCountdown } from './components/VerifyCountdown';
import { VerifyTimeline } from './components/VerifyTimeline';
import { VerifyVerdict } from './components/VerifyVerdict';
import { VerifyLogsDrawer } from './components/VerifyLogsDrawer';
import { VERIFY_MODE } from './constants/verify';
import { SANDBOX_HEALTH_TIMEOUT_MS_DEFAULT } from './constants/sandbox';

/**
 * The verify kind's panel (§ registry over switch — one entry in the panel
 * factory): a self-sufficient run console for the Docker-sandboxed
 * verification. The live state — the stage timeline (with each stage's
 * concrete activities: commands, container, health target, attempts, agent
 * tool calls, fix markers), the deadline countdowns (the health wait's budget
 * beside the run deadline), the streamed container
 * output and the terminal verdict — derives entirely from the node snapshot,
 * the flow's event feed (the same stream the chat rail polls) and the
 * sandbox-snapshot poll; the chat stays off for verify in both modes (the
 * engine has no chat role for the kind — the panel is the surface, not a
 * second one).
 */
export function VerifyView() {
  const { flow, node, action, actionPending, events } = useNodePanel();
  const [configuring, setConfiguring] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);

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

  // the live container-output poll: on while the container can be alive
  // (provisioning or running rows), off once the node is terminal — the
  // timeline's streaming row renders its loading/empty/error states itself
  const live = running || waiting;
  const snapshot = useSandboxSnapshot(flow.id, node.nodeKey, !pending, live);
  const liveLogs: LiveLogsState | null = live
    ? {
        content: snapshot.data?.sandbox.logs ?? null,
        failed: snapshot.isError,
        status: snapshot.data?.sandbox.status ?? null,
      }
    : null;

  const nodeEvents = nodeEventsOf(events, node.id);
  const progress = latestProgressOf(node);
  const steps = timelineStepsOf({ node, nodeEvents, liveLogs });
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
              ? 'Runs automatically when upstream steps finish.'
              : finished
                ? 'Verification completed.'
                : ''}
      </span>
      <div className="flex-1" />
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
        <Button variant="outline" disabled={actionPending} onClick={() => action(FLOW_ACTION.CANCEL, { nodeKey: node.nodeKey })}>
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
      headerEnd={
        pending ? null : (
          <Button size="sm" variant="outline" onClick={() => setLogsOpen(true)}>
            <ScrollText size={13} /> Container logs
          </Button>
        )
      }
    >
      {pending && (
        <EmptyHint icon={Container}>
          This node verifies the flow&apos;s work inside a Docker sandbox — {agentMode ? 'an agent exercises the live app' : 'the verify command runs against the started app'} and records the verdict.
        </EmptyHint>
      )}

      {!pending && (
        <Card className="p-3.5 mb-3.5">
          {running && (progress?.deadlineAt != null || healthWindow != null) && (
            <div className="mb-3 pb-3 border-b border-border/60 flex flex-col gap-1.5">
              {/* the health wait's budget — the dominant clock while the app
                  boots or re-probes (it can expire long before the run does) */}
              {healthWindow != null && (
                <VerifyCountdown label="health budget" deadlineAt={healthWindow.deadlineAt} windowMs={healthTimeoutMs} />
              )}
              {/* the run's durable deadline (the whole-run timeout_ms) */}
              {progress?.deadlineAt != null && (
                <VerifyCountdown deadlineAt={progress.deadlineAt} windowMs={timeoutMs} />
              )}
            </div>
          )}
          <VerifyTimeline steps={steps} liveLogs={liveLogs} />
          {maxFixAttempts > 0 && (
            <p className="mt-3 pt-2 border-t border-border/60 text-[11px] text-muted-foreground m-0">
              fix budget: {progress?.fixes ?? 0}/{maxFixAttempts} used — each failed verification spends one fix run
            </p>
          )}
          {maxFixAttempts === 0 && (
            <p className="mt-3 pt-2 border-t border-border/60 text-[11px] text-muted-foreground m-0">
              watch mode — the verdict is recorded, no fix runs
            </p>
          )}
        </Card>
      )}

      {verdict && <VerifyVerdict node={node} verdict={verdict} />}

      {configuring && <ConfigureNodeDialog flowId={flow.id} node={node} onClose={() => setConfiguring(false)} />}

      <VerifyLogsDrawer
        flowId={flow.id}
        nodeKey={node.nodeKey}
        open={logsOpen}
        onOpenChange={setLogsOpen}
        live={live}
      />
    </PanelShell>
  );
}
