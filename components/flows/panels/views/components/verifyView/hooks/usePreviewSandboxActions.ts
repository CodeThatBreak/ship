'use client';
import { useQueryClient } from '@tanstack/react-query';
import { FLOW_ACTION } from '@/constants/flow';
import { queryKeys } from '@/constants/queryKeys';
import type { useNodePanel } from '../../../../context';

type PanelActionAsync = ReturnType<typeof useNodePanel>['actionAsync'];

/** The preview-sandbox actions (Deploy / Stop preview): on success the
 *  sandbox snapshot is invalidated so the card reflects
 *  provisioning/teardown immediately (the 3s poll is the backstop);
 *  failures surface on the panel's actionError — nothing to do here. */
export function usePreviewSandboxActions(args: {
  flowId: string;
  nodeKey: string;
  actionAsync: PanelActionAsync;
}) {
  const queryClient = useQueryClient();

  const refreshSandbox = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.flows.sandbox(args.flowId, args.nodeKey) });

  const onDeploy = async () => {
    try {
      await args.actionAsync(FLOW_ACTION.PREVIEW_SANDBOX, { nodeKey: args.nodeKey });
      await refreshSandbox();
    } catch {
      // surfaced on actionError by the panel mutation
    }
  };

  const onStopPreview = async () => {
    try {
      await args.actionAsync(FLOW_ACTION.TEARDOWN_SANDBOX, { nodeKey: args.nodeKey });
      await refreshSandbox();
    } catch {
      // surfaced on actionError by the panel mutation
    }
  };

  return { onDeploy, onStopPreview };
}
