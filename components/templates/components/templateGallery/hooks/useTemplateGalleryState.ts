'use client';
import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import type { TableScreenAction } from '@/components/shared/tableScreen/types/action';
import { errorMessageOf } from '@/hooks/api/helpers/apiHelpers';
import type { TemplateRow } from '@/types/templates';
import { TEMPLATE_GALLERY_ACTION, TEMPLATE_GALLERY_ACTION_ID } from '../constants/action';
import { TEMPLATE_GALLERY_DIALOG_KIND } from '../constants';
import type { TemplateGalleryAction } from '../types/action';
import type { TemplateGalleryDialogState } from '../types';
import type { ImportDraft } from '../components/ImportTemplateDialog';
import { useCreateTemplate } from './useCreateTemplate';
import { useDeleteTemplate } from './useDeleteTemplate';
import { useDuplicateTemplate } from './useDuplicateTemplate';

type TemplateGalleryStateInput = {
  refreshAll: () => void;
};

/** The overlay dialogs owned directly by this hook (delete is derived from
 *  `useDeleteTemplate`'s pending template, like the flows screen). */
type OverlayDialog =
  | { kind: typeof TEMPLATE_GALLERY_DIALOG_KIND.IMPORT }
  | { kind: typeof TEMPLATE_GALLERY_DIALOG_KIND.PAYLOAD; template: TemplateRow }
  | null;

/**
 * State layer for the gallery screen: owns everything that is not fetching —
 * the search text, the create/duplicate/delete mutations, the single open
 * dialog (import draft included, so the paste box survives the dialog
 * unmounting between opens), navigation, and the single `onAction` dispatch
 * every consumer (row actions, toolbar, header, overlay, and the table
 * chrome) goes through — it accepts both the gallery intents and the table
 * intents it translates (search, header/toolbar actions, row click,
 * refresh/retry). The screen derives rows and the error from the query it
 * already owns; create/duplicate failures surface via `actionError`.
 */
export function useTemplateGalleryState({ refreshAll }: TemplateGalleryStateInput) {
  const router = useRouter();
  const createTemplate = useCreateTemplate();
  const duplicateTemplate = useDuplicateTemplate();
  const deleteTemplate = useDeleteTemplate();
  const [search, setSearch] = useState('');
  const [overlayDialog, setOverlayDialog] = useState<OverlayDialog>(null);
  /** the import dialog's YAML draft + in-dialog error — kept here so the
   *  paste box survives the dialog unmounting between opens */
  const [importDraft, setImportDraft] = useState<ImportDraft>({ yaml: '', error: null });

  const { create, isPending: createPending, error: createError } = createTemplate;
  const { duplicate } = duplicateTemplate;
  const { requestDelete, confirm: confirmDelete, close: closeDelete } = deleteTemplate;

  const onImportDraftChange = useCallback((patch: Partial<ImportDraft>) => {
    setImportDraft(draft => ({ ...draft, ...patch }));
  }, []);

  const onAction = useCallback(
    (action: TemplateGalleryAction | TableScreenAction<TemplateRow>) => {
      switch (action.type) {
        case TEMPLATE_GALLERY_ACTION.OPEN:
          void router.push(`/templates/${action.payload.template.id}`);
          return;
        case TABLE_SCREEN_ACTION.ROW_CLICKED:
          void router.push(`/templates/${action.payload.row.id}`);
          return;
        case TEMPLATE_GALLERY_ACTION.DUPLICATE:
          duplicate(action.payload.template);
          return;
        case TEMPLATE_GALLERY_ACTION.REQUEST_DELETE:
          requestDelete(action.payload.template);
          return;
        case TEMPLATE_GALLERY_ACTION.CONFIRM_DELETE:
          confirmDelete(action.payload.template);
          return;
        case TEMPLATE_GALLERY_ACTION.REQUEST_WEBHOOK_PAYLOAD:
          setOverlayDialog({ kind: TEMPLATE_GALLERY_DIALOG_KIND.PAYLOAD, template: action.payload.template });
          return;
        case TEMPLATE_GALLERY_ACTION.IMPORTED:
          void router.push(`/templates/${action.payload.id}`);
          return;
        case TEMPLATE_GALLERY_ACTION.CLOSE_DIALOG:
          closeDelete();
          setOverlayDialog(null);
          return;
        case TABLE_SCREEN_ACTION.SEARCH_CHANGED:
          setSearch(action.payload.value);
          return;
        case TABLE_SCREEN_ACTION.HEADER_ACTION_CLICKED:
          if (action.payload.actionId === TEMPLATE_GALLERY_ACTION_ID.TEMPLATE_NODES) {
            void router.push('/templates/nodes');
          }
          return;
        case TABLE_SCREEN_ACTION.TOOLBAR_ACTION_CLICKED:
          if (action.payload.actionId === TEMPLATE_GALLERY_ACTION_ID.IMPORT) {
            setOverlayDialog({ kind: TEMPLATE_GALLERY_DIALOG_KIND.IMPORT });
          }
          if (action.payload.actionId === TEMPLATE_GALLERY_ACTION_ID.CREATE) create();
          return;
        case TABLE_SCREEN_ACTION.REFRESH:
        case TABLE_SCREEN_ACTION.RETRY:
          refreshAll();
          return;
      }
    },
    [router, duplicate, requestDelete, confirmDelete, closeDelete, create, refreshAll]
  );

  let dialog: TemplateGalleryDialogState = overlayDialog;
  if (deleteTemplate.pendingTemplate) {
    dialog = {
      kind: TEMPLATE_GALLERY_DIALOG_KIND.DELETE,
      template: deleteTemplate.pendingTemplate,
      busy: deleteTemplate.busy,
      errorMessage: deleteTemplate.errorMessage,
    };
  }

  return {
    search,
    dialog,
    importDraft,
    onImportDraftChange,

    createPending,
    duplicateDisabled: duplicateTemplate.isPending,
    deleteDisabled: deleteTemplate.isPending,
    actionError: errorMessageOf(createError) ?? errorMessageOf(duplicateTemplate.error),

    onAction,
  };
}
