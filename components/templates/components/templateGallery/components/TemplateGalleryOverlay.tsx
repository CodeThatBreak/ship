'use client';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { WebhookPayloadDialog } from '@/components/templateEditor/components/webhook/WebhookPayloadDialog';
import type { TemplateRow } from '@/types/templates';
import { TEMPLATE_GALLERY_DIALOG_KIND } from '../constants';
import { TEMPLATE_GALLERY_ACTION } from '../constants/action';
import type { TemplateGalleryAction } from '../types/action';
import type { TemplateGalleryDialogState } from '../types';
import { ImportTemplateDialog, type ImportDraft } from './ImportTemplateDialog';

/** The template's pinned repo from its trigger, when it declares one. */
function defaultRepoIdOf(template: TemplateRow): string | null {
  if (typeof template.trigger?.repo_id === 'string') return template.trigger.repo_id;
  return null;
}

/**
 * The gallery screen's overlay: renders the single dialog named by the
 * `dialog` state from `useTemplateGalleryState` (delete confirm, YAML
 * import, or the copy-webhook-payload picker), or nothing when no dialog
 * is open. Confirm/close/imported intents go back through the shared
 * `onAction` dispatch; the import draft itself is owned by the state hook.
 */
export function TemplateGalleryOverlay({
  dialog,
  importDraft,
  onImportDraftChange,
  onAction,
}: {
  dialog: TemplateGalleryDialogState;
  importDraft: ImportDraft;
  onImportDraftChange: (patch: Partial<ImportDraft>) => void;
  onAction: (action: TemplateGalleryAction) => void;
}) {
  if (!dialog) return null;

  if (dialog.kind === TEMPLATE_GALLERY_DIALOG_KIND.IMPORT) {
    return (
      <ImportTemplateDialog
        open
        draft={importDraft}
        onDraftChange={onImportDraftChange}
        onClose={() => onAction({ type: TEMPLATE_GALLERY_ACTION.CLOSE_DIALOG })}
        onImported={id => onAction({ type: TEMPLATE_GALLERY_ACTION.IMPORTED, payload: { id } })}
      />
    );
  }

  if (dialog.kind === TEMPLATE_GALLERY_DIALOG_KIND.PAYLOAD) {
    return (
      <WebhookPayloadDialog
        key={dialog.template.id}
        template={dialog.template}
        defaultRepoId={defaultRepoIdOf(dialog.template)}
        onClose={() => onAction({ type: TEMPLATE_GALLERY_ACTION.CLOSE_DIALOG })}
      />
    );
  }

  const { template } = dialog;
  return (
    <ConfirmDialog
      open
      busy={dialog.busy}
      errorMessage={dialog.errorMessage}
      destructive
      title={<>Delete template &quot;{template.name}&quot;?</>}
      description="The template and its graph are removed. Instances on running flows snapshot at creation and are unaffected."
      confirmLabel="Delete template"
      onConfirm={() =>
        onAction({ type: TEMPLATE_GALLERY_ACTION.CONFIRM_DELETE, payload: { template } })
      }
      onClose={() => onAction({ type: TEMPLATE_GALLERY_ACTION.CLOSE_DIALOG })}
    />
  );
}
