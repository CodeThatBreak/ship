'use client';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { TEMPLATE_NODES_CATALOG_DIALOG_KIND } from '../constants';
import { TEMPLATE_NODES_CATALOG_ACTION } from '../constants/action';
import type { TemplateNodesCatalogAction } from '../types/action';
import type { TemplateNodesCatalogDialogState } from '../types';
import { NodeOverlayPage } from './NodeOverlayPage';

/**
 * The node-catalog screen's overlay: renders the single dialog named by the
 * `dialog` state from `useTemplateNodesCatalogState` (the create/configure
 * overlay page or the delete confirm), or nothing when no dialog is open.
 * Confirm/close intents go back through the shared `onAction` dispatch.
 */
export const TemplateNodesCatalogOverlay = ({
  dialog,
  onAction,
}: {
  dialog: TemplateNodesCatalogDialogState;
  onAction: (action: TemplateNodesCatalogAction) => void;
}) => {
  if (!dialog) return null;

  if (dialog.kind === TEMPLATE_NODES_CATALOG_DIALOG_KIND.CONFIGURE) {
    return (
      <NodeOverlayPage
        node={dialog.node}
        onClose={() => onAction({ type: TEMPLATE_NODES_CATALOG_ACTION.CLOSE_DIALOG })}
      />
    );
  }

  const { node } = dialog;
  return (
    <ConfirmDialog
      open
      busy={dialog.busy}
      errorMessage={dialog.errorMessage}
      destructive
      title={<>Delete node &quot;{node.name}&quot;?</>}
      description="The node disappears from every template's Library. Nodes still placed in templates can't be deleted. Remove them there first."
      confirmLabel="Delete node"
      onConfirm={() => onAction({ type: TEMPLATE_NODES_CATALOG_ACTION.CONFIRM_DELETE, payload: { node } })}
      onClose={() => onAction({ type: TEMPLATE_NODES_CATALOG_ACTION.CLOSE_DIALOG })}
    />
  );
};
