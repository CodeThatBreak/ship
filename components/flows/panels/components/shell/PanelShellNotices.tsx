'use client';

import { Clock, Square, X } from 'lucide-react';
import type { FlowData, Node } from '@/types/flow';
import { FLOW_ACTION, FLOW_STATUS } from '@/constants/flow';
import { ErrorMessage } from '@/components/shared/ErrorMessage';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageOf, errorCodeOf } from '@/hooks/fetchJson';
import { API_ERROR_CODE, SKIPPED_DUPLICATE_TRIGGER_COPY } from '@/constants/api';
import { WaitBanner } from './WaitBanner';
import { useNodePanel } from '../../context';
import { latestNodeFailureEvent } from '../../utils/nodeFailure';

/** The shell's inline notices: skipped duplicate trigger, action error,
 *  failed step, waiting banner, and the centered running state. */
export function PanelShellNotices({
  node,
  cockpitFlow,
  hideFailed,
  showRunningState,
  runningLabel,
  runningActionLabel,
  failedRetryLabel,
  actionRetryLabel,
  fullBleed,
}: {
  node: Node;
  cockpitFlow?: FlowData;
  hideFailed?: boolean;
  showRunningState: boolean;
  runningLabel: string;
  runningActionLabel: string;
  failedRetryLabel: string;
  actionRetryLabel: string;
  fullBleed: boolean;
}) {
  const { action, actionPending, actionError, retryAction, resetAction, events } = useNodePanel();
  const actionMessage = errorMessageOf(actionError);
  const failureEvent = node.status === FLOW_STATUS.FAILED ? latestNodeFailureEvent(events, node) : null;
  const failureMessage =
    failureEvent && failureEvent.message ? failureEvent.message : 'Check the activity feed for details.';
  // a skipped duplicate trigger (step 06) is not a failure — the node is
  // already running, so it surfaces as friendly notice without a Retry
  const actionSkipped = errorCodeOf(actionError) === API_ERROR_CODE.SKIPPED_DUPLICATE_TRIGGER;
  const hasNotices =
    actionSkipped ||
    Boolean(actionMessage) ||
    (!hideFailed && node.status === FLOW_STATUS.FAILED) ||
    node.status === FLOW_STATUS.WAITING ||
    (node.status === FLOW_STATUS.RUNNING && showRunningState);

  const notices = (
    <>
      {actionSkipped && (
        <Alert className="mb-3.5">
          <Clock size={16} className="shrink-0" />
          <span className="flex-1">{SKIPPED_DUPLICATE_TRIGGER_COPY}</span>
          <Button size="sm" variant="ghost" onClick={() => resetAction()}>
            Dismiss
          </Button>
        </Alert>
      )}
      {!actionSkipped && actionMessage && (
        <ErrorMessage
          title="Action failed"
          message={
            <>
              <span>{actionMessage}</span>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="mt-2 text-destructive"
                onClick={() => resetAction()}
              >
                <X size={12} /> Dismiss
              </Button>
            </>
          }
          action={{
            label: actionRetryLabel,
            onClick: () => retryAction(),
            disabled: actionPending,
          }}
          className="mb-6"
        />
      )}
      {!hideFailed && node.status === FLOW_STATUS.FAILED && (
        <ErrorMessage
          title="This step failed"
          message={failureMessage}
          action={{
            label: failedRetryLabel,
            onClick: () => action(FLOW_ACTION.RETRY, { nodeKey: node.nodeKey }),
            disabled: actionPending,
          }}
        />
      )}
      {node.status === FLOW_STATUS.WAITING && <WaitBanner flow={cockpitFlow} node={node} />}
      {/* Agentic nodes already surface their running state in the chat rail
          (and swap the composer's send button for a stop button), so the
          centered "agent is working" block would be a duplicate here. */}
      {node.status === FLOW_STATUS.RUNNING && showRunningState && (
        <div className="flex flex-col items-center justify-center text-center px-5 py-8 gap-2">
          <Spinner className="size-[22px] border-[3px]" />
          <p className="text-muted-foreground text-sm font-medium m-0">{runningLabel}</p>
          <p className="text-muted-foreground text-xs m-0">Watch the activity feed →</p>
          <Button
            size="sm"
            variant="ghost"
            className="mt-1"
            disabled={actionPending}
            onClick={() => action(FLOW_ACTION.CANCEL, { nodeKey: node.nodeKey })}
          >
            <Square size={12} /> {runningActionLabel}
          </Button>
        </div>
      )}
    </>
  );

  if (fullBleed && hasNotices) {
    return <div className="px-5 py-4">{notices}</div>;
  }
  return notices;
}
