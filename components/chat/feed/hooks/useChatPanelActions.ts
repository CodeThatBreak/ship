import { useCallback } from 'react';

import type { ModelChoice } from '@/types/modelSpec';
import type { ChatAction } from '../../types/action';
import { ACTION_TYPES } from '../../constants/action';

/**
 * The rail-owned action routing (AGENTS §2.4: no feature forks inside the
 * composer): SET_MODEL is the generic rail's model pick; feature-owned
 * actions (the plan's THREAD_CHANGED) flow to the panel's `onAction` seam.
 * `onSend` is the composer's send target: the feature's `sendMutationFn`
 * when given (it receives the draft text with the current model pick and
 * thread), else the rail's standard chat send.
 */
export function useChatPanelActions({
  onAction,
  setModelChoice,
  resetSendError,
  sendMessageMutation,
}: {
  onAction?: (action: ChatAction) => void;
  setModelChoice?: (choice: ModelChoice | null) => void;
  resetSendError: () => void;
  sendMessageMutation: (draft: string) => void;
}): {
  handleAction: (action: ChatAction) => void;
  onThreadChange: (threadId: string) => void;
  onSend: (draft: string) => void;
} {
  const handleAction = useCallback(
    (action: ChatAction) => {
      if (action.type === ACTION_TYPES.SET_MODEL) {
        setModelChoice?.(action.payload.model);
        return;
      }
      if (action.type === ACTION_TYPES.DRAFT_CHANGED) {
        resetSendError();
      }
      onAction?.(action);
    },
    [onAction, setModelChoice, resetSendError]
  );

  const onThreadChange = useCallback(
    (threadId: string) => {
      handleAction({ type: ACTION_TYPES.THREAD_CHANGED, payload: { threadId } });
    },
    [handleAction]
  );

  const onSend = useCallback((draft: string) => sendMessageMutation(draft), [sendMessageMutation]);

  return { handleAction, onThreadChange, onSend };
}
