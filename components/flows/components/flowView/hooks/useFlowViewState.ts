'use client';
import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import type { TableScreenAction } from '@/components/shared/tableScreen/types/action';
import type { FlowSummary } from '@/types/flows';
import { FLOW_VIEW, isFlowView, type FlowView } from '../../../constants/flowViews';
import { FLOWS_VIEW_ACTION } from '../constants/action';
import { FLOWS_DIALOG_KIND } from '../constants';
import type { FlowsViewAction } from '../types/action';
import type { FlowsDialogState } from '../types';
import { useDeleteFlow } from './useDeleteFlow';
import { useFinishFlow } from './useFinishFlow';

type FlowsViewStateInput = {
  refreshAll: () => void;
};

/**
 * State layer for the flows screen: owns everything that is not fetching —
 * the active view, both confirm-dialog mutations (`useDeleteFlow` /
 * `useFinishFlow`), navigation, and the single `onAction` dispatch every
 * consumer (row actions, toolbar, overlay, and the table chrome) goes
 * through — it accepts both the flows intents and the table intents it
 * translates (row click, view change, refresh/retry). The screen derives
 * rows, empty copy and the error from the query it already owns.
 */
export function useFlowViewState({ refreshAll }: FlowsViewStateInput) {
  const router = useRouter();
  const deleteFlow = useDeleteFlow();
  const finishFlow = useFinishFlow();
  const [selectedViewId, setSelectedViewId] = useState<FlowView>(FLOW_VIEW.ALL);

  const { requestDelete, confirm: confirmDelete, close: closeDelete } = deleteFlow;
  const { requestFinish, confirm: confirmFinish, close: closeFinish } = finishFlow;

  const onAction = useCallback(
    (action: FlowsViewAction | TableScreenAction<FlowSummary>) => {
      switch (action.type) {
        case FLOWS_VIEW_ACTION.OPEN:
          void router.push(`/flows/${action.payload.flow.id}`);
          return;
        case TABLE_SCREEN_ACTION.ROW_CLICKED:
          void router.push(`/flows/${action.payload.row.id}`);
          return;
        case FLOWS_VIEW_ACTION.REQUEST_DELETE:
          requestDelete(action.payload.flow);
          return;
        case FLOWS_VIEW_ACTION.REQUEST_FINISH:
          requestFinish(action.payload.flow);
          return;
        case FLOWS_VIEW_ACTION.CONFIRM_DELETE:
          confirmDelete(action.payload.flow);
          return;
        case FLOWS_VIEW_ACTION.CONFIRM_FINISH:
          confirmFinish(action.payload.flow);
          return;
        case FLOWS_VIEW_ACTION.CLOSE_DIALOG:
          closeDelete();
          closeFinish();
          return;
        case TABLE_SCREEN_ACTION.VIEW_CHANGED:
          if (!isFlowView(action.payload.viewId)) return;
          setSelectedViewId(action.payload.viewId);
          return;
        case TABLE_SCREEN_ACTION.REFRESH:
        case TABLE_SCREEN_ACTION.RETRY:
          refreshAll();
          return;
      }
    },
    [router, requestDelete, requestFinish, confirmDelete, confirmFinish, closeDelete, closeFinish, refreshAll]
  );

  let dialog: FlowsDialogState = null;
  if (deleteFlow.pendingFlow) {
    dialog = {
      kind: FLOWS_DIALOG_KIND.DELETE,
      flow: deleteFlow.pendingFlow,
      busy: deleteFlow.busy,
      errorMessage: deleteFlow.errorMessage,
    };
  } else if (finishFlow.pendingFlow) {
    dialog = {
      kind: FLOWS_DIALOG_KIND.FINISH,
      flow: finishFlow.pendingFlow,
      busy: finishFlow.busy,
      errorMessage: finishFlow.errorMessage,
    };
  }

  return {
    selectedViewId,

    deleteDisabled: deleteFlow.isPending,
    finishDisabled: finishFlow.isPending,

    dialog,
    onAction,
  };
}
