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
  latestProgressOf,
  maxFixAttemptsOf,
  nodeEventsOf,
  runStepsOf,
  sandboxFactsOf,
  verifyAttemptsOf,
  verifyModeOf,
  verdictOf,
} from './utils/verifyRun';
import { VerifyStepTracker } from './components/VerifyStepTracker';
import { VerifyCountdown } from './components/VerifyCountdown';
import { VerifyAttempts } from './components/VerifyAttempts';
import { VerifyAgentActivity } from './components/VerifyAgentActivity';
import { VerifyVerdict } from './components/VerifyVerdict';
import { VerifyLogsDrawer } from './components/VerifyLogsDrawer';
import { VERIFY_MODE } from './constants/verify';

/**
 * The verify kind's panel (§ registry over switch — one entry in the panel
 * factory): a self-sufficient run console for the Docker-sandboxed
 * verification. The live state — step tracker, deadline countdown, attempt
 * timeline, agent activity, terminal verdict — derives entirely from the
 * node snapshot and the flow's event feed (the same stream the chat rail
 * polls); the chat stays off for verify in both modes (the engine has no
 * chat role for the kind — the panel is the surface, not a second one).
 */
export function VerifyView() {
  const { flow, node, action, actionPending, events } = useNodePanel();
  const [configuring, setConfiguring] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);

  const nodeEvents = nodeEventsOf(events, node.id);
  const progress = latestProgressOf(node);
  const mode = verifyModeOf(node);
  const maxFixAttempts = maxFixAttemptsOf(node);
  const steps = runStepsOf({ node, nodeEvents });
  const attempts = verifyAttemptsOf(nodeEvents);
  const facts = sandboxFactsOf(nodeEvents);
  const verdict = verdictOf(node);
  const agentMode = mode === VERIFY_MODE.AGENT;

  const pending = node.status === FLOW_STATUS.PENDING;
  const running = node.status === FLOW_STATUS.RUNNING;
  const awaitingApproval = node.status === FLOW_STATUS.AWAITING_APPROVAL;
  const finished = isTerminalFlowStatus(node.status);
  const reconfigurable = pending || node.status === FLOW_STATUS.FAILED;
  const branches = flow.branches ?? [];
  const openPrVisible = branches.length > 0 && isPanelVerbEligible(node.status);
  const cfg = (node.config ?? {}) as Record<string, unknown>;
  const timeoutMs = typeof cfg.timeout_ms === 'number' ? cfg.timeout_ms : null;

  const footer = (
    <>
      <span className="text-xs text-muted-foreground">
        {running
          ? 'The verification sandbox is live. Stop cancels the run and tears the container down.'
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
      {running && (
        <Card className="p-3.5 mb-3.5">
          <VerifyStepTracker steps={steps} />
          {progress?.deadlineAt != null && (
            <div className="mt-2">
              <VerifyCountdown deadlineAt={progress.deadlineAt} windowMs={timeoutMs} />
            </div>
          )}
          <div className="mt-2 flex items-center gap-3 flex-wrap text-[12px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Container size={12} /> {facts.image ?? 'sandbox'}
            </span>
            {facts.baseUrl && <span className="font-mono text-[11px]">{facts.baseUrl}</span>}
            <span>mode: {agentMode ? 'agent' : 'command'}</span>
            {maxFixAttempts > 0 && (
              <span>
                fix budget: {(progress?.fixes ?? 0)}/{maxFixAttempts} used
              </span>
            )}
            {maxFixAttempts === 0 && <span>watch mode — no fix runs</span>}
          </div>
        </Card>
      )}

      {attempts.length > 0 && (
        <Card className="p-3.5 mb-3.5">
          <VerifyAttempts attempts={attempts} mode={mode} />
        </Card>
      )}

      {agentMode && (running || node.status === FLOW_STATUS.WAITING) && (
        <Card className="p-3.5 mb-3.5">
          <VerifyAgentActivity nodeEvents={nodeEvents} />
        </Card>
      )}

      {verdict && <VerifyVerdict node={node} verdict={verdict} />}

      {pending && (
        <EmptyHint icon={Container}>
          This node verifies the flow&apos;s work inside a Docker sandbox — {agentMode ? 'an agent exercises the live app' : 'the verify command runs against the started app'} and records the verdict.
        </EmptyHint>
      )}

      {configuring && <ConfigureNodeDialog flowId={flow.id} node={node} onClose={() => setConfiguring(false)} />}

      <VerifyLogsDrawer
        flowId={flow.id}
        nodeKey={node.nodeKey}
        open={logsOpen}
        onOpenChange={setLogsOpen}
        live={running || node.status === FLOW_STATUS.WAITING}
      />
    </PanelShell>
  );
}
