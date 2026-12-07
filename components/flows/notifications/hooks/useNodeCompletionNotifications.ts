'use client';
import { useEffect, useRef } from 'react';
import { FLOW_STATUS } from '@/constants/flow';
import type { Node } from '@/types/flow';
import { NOTIFICATION_TEXT } from '../constants/nodeNotifications';
import { showDesktopNotification } from '../utils/desktopNotification';
import { nodeTransitionsOf } from '../utils/nodeCompletion';

/**
 * Desktop alerts for nodes that finish while the cockpit is open.
 *
 * The alert fires on a *transition*, not on a status alone: a node that
 * arrives already `done` in the first snapshot (opening a finished flow, a
 * reload) did its work before anyone was watching, so it stays silent. Only a
 * node that moves out of a non-terminal status into done/failed notifies —
 * exactly "the node finished its work". Each node alerts at most once per
 * status per flow session, so a poll that re-delivers a snapshot can't
 * double-alert.
 *
 * `enabled` is the header bell (preference and browser permission). Transitions
 * are still tracked while it is off, so switching alerts back on doesn't replay
 * everything that completed in the meantime.
 */
export const useNodeCompletionNotifications = ({
  flowId,
  taskKey,
  nodes,
  enabled,
}: {
  flowId: string;
  taskKey: string;
  nodes: readonly Node[];
  enabled: boolean;
}): void => {
  const previousNodesRef = useRef<readonly Node[] | null>(null);

  useEffect(() => {
    const previous = previousNodesRef.current;
    previousNodesRef.current = nodes;

    // the first snapshot of a session is the baseline, not news
    if (previous === null) return;

    // Diffing statuses is the dedupe: a poll that re-delivers a finished node
    // yields no transition, while a genuine re-run (failed → running → failed)
    // yields a fresh completion for the second failure.
    for (const completion of nodeTransitionsOf(previous, nodes)) {
      if (!enabled) continue;

      const finished = completion.status === FLOW_STATUS.DONE;
      showDesktopNotification({
        title: finished
          ? NOTIFICATION_TEXT.finishedTitle(taskKey, completion.nodeLabel)
          : NOTIFICATION_TEXT.failedTitle(taskKey, completion.nodeLabel),
        body: finished ? NOTIFICATION_TEXT.finishedBody : NOTIFICATION_TEXT.failedBody,
        tag: NOTIFICATION_TEXT.tag(flowId, completion.nodeKey),
      });
    }
  }, [nodes, enabled, flowId, taskKey]);
};
