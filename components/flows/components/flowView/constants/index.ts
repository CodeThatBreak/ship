import { FLOW_VIEW, type FlowView } from '../../../constants/flowViews';

/** Which confirm dialog the flows overlay shows (see `FlowsDialogState`). */
export const FLOWS_DIALOG_KIND = {
  DELETE: 'delete',
  FINISH: 'finish',
} as const;

/** Empty-table copy per switchable view. */
export const EMPTY_MESSAGE_BY_VIEW: Readonly<Record<FlowView, string>> = {
  [FLOW_VIEW.ALL]: 'No flows.',
  [FLOW_VIEW.RUNNING]: 'Nothing running. Agents show up here when a flow starts.',
  [FLOW_VIEW.FINISHED]: 'Nothing finished yet.',
};
