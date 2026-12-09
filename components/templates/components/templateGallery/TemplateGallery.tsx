'use client';
/**
 * The template gallery (§8) — the Templates page's island. The page's Server
 * Component prefetches the first paint's rows into TanStack Query; data lives
 * in `useTemplateGalleryQuery` (fetching rows); state and actions live in
 * `useTemplateGalleryState` (search, create/duplicate/delete mutations, the
 * open dialog) — and every consumer here (table chrome, columns, overlay)
 * only dispatches through its single `onAction`, which also accepts the
 * table intents. Starters (built-ins) are pinned first, then your templates
 * by updated date; starters' open action is labeled "Preview" (read-only).
 */
import { useMemo } from 'react';
import { Blocks, Plus, Upload } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { TableScreen } from '@/components/shared/tableScreen/TableScreen';
import { TABLE_SCREEN_HEADER_ACTION_VARIANT } from '@/components/shared/tableScreen/components/header/constants/header';
import type { TemplateRow } from '@/types/templates';
import { TEMPLATE_GALLERY_EMPTY_MESSAGE } from './constants';
import { TEMPLATE_GALLERY_ACTION_ID } from './constants/action';
import { TemplateGalleryOverlay } from './components/TemplateGalleryOverlay';
import { useTemplateGalleryState } from './hooks/useTemplateGalleryState';
import { useTemplateGalleryQuery } from './hooks/useTemplateGalleryQuery';
import { templateColumns } from './utils/templateColumns';
import { templatesTableError } from './utils/templatesTableError';
import { visibleTemplates } from './utils/templateRows';

const templateRowId = (t: TemplateRow) => t.id;

export function TemplateGallery() {
  const { data, listError, loading, refreshing, refreshAll } = useTemplateGalleryQuery();

  const {
    search,
    dialog,
    importDraft,
    onImportDraftChange,
    createPending,
    duplicateDisabled,
    deleteDisabled,
    actionError,
    onAction,
  } = useTemplateGalleryState({ refreshAll });

  const rows = useMemo(() => visibleTemplates(data, search), [data, search]);

  const error = useMemo(() => templatesTableError({ listError, actionError }), [listError, actionError]);

  const columns = useMemo(
    () => templateColumns(onAction, { duplicateDisabled, deleteDisabled }),
    [onAction, duplicateDisabled, deleteDisabled]
  );

  const headerActions = useMemo(
    () => [
      {
        id: TEMPLATE_GALLERY_ACTION_ID.TEMPLATE_NODES,
        label: 'Template nodes',
        icon: <Blocks size={13} />,
        variant: TABLE_SCREEN_HEADER_ACTION_VARIANT.BUTTON,
      },
    ],
    []
  );

  const toolbar = useMemo(
    () => ({
      actions: [
        {
          id: TEMPLATE_GALLERY_ACTION_ID.IMPORT,
          label: 'Import YAML',
          icon: <Upload size={13} />,
          variant: TABLE_SCREEN_HEADER_ACTION_VARIANT.BUTTON,
        },
        {
          id: TEMPLATE_GALLERY_ACTION_ID.CREATE,
          label: 'New template',
          icon: createPending ? <Spinner className="size-3.5" /> : <Plus size={13} />,
          variant: TABLE_SCREEN_HEADER_ACTION_VARIANT.BUTTON,
          disabled: createPending,
        },
      ],
      showRefresh: true,
      refreshing,
    }),
    [createPending, refreshing]
  );

  return (
    <>
      <TableScreen<TemplateRow>
        title="Templates"
        description="Flow templates compose built-in and your own nodes. Edit here or ship YAML."
        actions={headerActions}
        search={{ value: search, placeholder: 'Search templates…' }}
        toolbar={toolbar}
        columns={columns}
        rows={rows}
        getRowId={templateRowId}
        loading={loading}
        error={error}
        emptyMessage={TEMPLATE_GALLERY_EMPTY_MESSAGE}
        rowClickable
        onAction={onAction}
      />

      <TemplateGalleryOverlay dialog={dialog} importDraft={importDraft} onImportDraftChange={onImportDraftChange} onAction={onAction} />
    </>
  );
}
