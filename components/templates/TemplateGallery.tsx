'use client';
/**
 * The template gallery (§8) — the Templates page's island. The page's Server
 * Component passed the first paint's rows in (`initialTemplates`); this
 * container hydrates them into TanStack Query and owns the interactivity:
 *  - renders through the shared `TableScreen` with the starters (built-ins)
 *    pinned first, then your templates by updated date;
 *  - "New template" creates an *Untitled flow* instantly and opens the editor —
 *    no name dialog speed bump (the name lives in the editor's Flow settings);
 *  - delete asks through the styled confirm dialog (no native confirm());
 *  - import takes a file (upload or drag-drop) or paste — the ImportTemplate
 *    dialog owns that surface;
 *  - starters' open action is labeled "Preview" (they're read-only).
 */
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Blocks, Plus, Upload } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { ConfirmDeleteDialog } from '@/components/shared/ConfirmDeleteDialog';
import { TableScreen, type TableScreenProps } from '@/components/shared/tableScreen/TableScreen';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import type { TableScreenAction } from '@/components/shared/tableScreen/types/action';
import { TABLE_SCREEN_HEADER_ACTION_VARIANT } from '@/components/shared/tableScreen/components/header/constants/header';
import { WebhookPayloadDialog } from '@/components/templateEditor/components/webhook/WebhookPayloadDialog';
import { queryKeys } from '@/constants/queryKeys';
import { postJson } from '@/hooks/fetchJson';
import { apiFetch } from '@/hooks/localApiToken';
import { useTemplateList } from './hooks/useTemplateList';
import { buildTemplateColumns } from './components/TemplateColumns';
import { ImportTemplateDialog, type ImportDraft } from './components/ImportTemplateDialog';
import { getTemplateActions } from './utils/templateActions';
import { TEMPLATE_GALLERY_ACTION_ID } from './constants';
import { matchesTemplateSearch, sortTemplates } from './utils/templateRows';
import type { TemplateRow } from './types';

const templateRowId = (t: TemplateRow) => t.id;

export function TemplateGallery() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: queryKeys.templatesGallery });

  const [search, setSearch] = useState('');
  const [pageError, setPageError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  /** the import dialog's YAML draft + in-dialog error — kept here so the
   *  paste box survives the dialog unmounting between opens */
  const [importDraft, setImportDraft] = useState<ImportDraft>({ yaml: '', error: null });
  /** the template behind the styled delete confirm (was the native confirm) */
  const [pendingDelete, setPendingDelete] = useState<TemplateRow | null>(null);
  /** the template behind the copy-webhook-payload dialog (harness/repo pick) */
  const [payloadTarget, setPayloadTarget] = useState<TemplateRow | null>(null);

  // the server-hydrated list — every mutation invalidates this key and the
  // refetch runs through /api/templates
  const templatesQuery = useTemplateList();

  /** A1: "New template" creates an *Untitled flow* instantly and opens the
   *  editor — the name is edited in the editor's Flow settings, not here. */
  const createMutation = useMutation({
    mutationFn: () => postJson<{ id: string }>('/api/templates', JSON.stringify({})),
    onMutate: () => setPageError(null),
    onSuccess: ({ id }) => {
      invalidate();
      router.push(`/templates/${id}`);
    },
    onError: e => setPageError(e.message),
  });

  /** Duplicate = export YAML + import (exercises the round-trip path). */
  const duplicateMutation = useMutation({
    mutationFn: async (t: TemplateRow) => {
      const res = await fetch(`/api/templates/${t.id}/export`);
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const yaml = await res.text();
      return postJson<{ id: string }>('/api/templates/import', JSON.stringify({ yaml, namePrefix: 'Copy' }));
    },
    onSuccess: ({ id }) => router.push(`/templates/${id}`),
    onMutate: () => setPageError(null),
    onError: e => setPageError(e.message),
    onSettled: invalidate,
  });

  /** The confirm's destructive action (A2): delete, then refresh. */
  const removeMutation = useMutation({
    mutationFn: async (t: TemplateRow) => {
      const res = await apiFetch(`/api/templates/${t.id}`, { method: 'DELETE' });
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok || payload?.error) {
        throw new Error(payload?.error ?? `Request failed (${res.status})`);
      }
    },
    onMutate: () => setPageError(null),
    onError: e => setPageError(e.message),
    onSettled: invalidate,
  });

  const rowBusy = (mutation: { isPending: boolean; variables?: TemplateRow }, t: TemplateRow) =>
    mutation.isPending && mutation.variables?.id === t.id;

  const rows = useMemo(
    () => sortTemplates((templatesQuery.data ?? []).filter(t => matchesTemplateSearch(t, search))),
    [templatesQuery.data, search]
  );

  const columns = buildTemplateColumns(t =>
    getTemplateActions(t, {
      busyDuplicate: rowBusy(duplicateMutation, t),
      busyDelete: rowBusy(removeMutation, t),
      onOpen: () => router.push(`/templates/${t.id}`),
      onDuplicate: () => duplicateMutation.mutate(t),
      onPickPayload: () => setPayloadTarget(t),
      onPickDelete: () => setPendingDelete(t),
    })
  );

  // Every table interaction lands here; unmatched action ids fall through.
  const onTableAction = (action: TableScreenAction<TemplateRow>) => {
    switch (action.type) {
      case TABLE_SCREEN_ACTION.SEARCH_CHANGED:
        setSearch(action.payload.value);
        return;
      case TABLE_SCREEN_ACTION.HEADER_ACTION_CLICKED:
        if (action.payload.actionId === TEMPLATE_GALLERY_ACTION_ID.TEMPLATE_NODES) {
          router.push('/templates/nodes');
        }
        return;
      case TABLE_SCREEN_ACTION.TOOLBAR_ACTION_CLICKED:
        if (action.payload.actionId === TEMPLATE_GALLERY_ACTION_ID.IMPORT) setImporting(true);
        if (action.payload.actionId === TEMPLATE_GALLERY_ACTION_ID.CREATE) createMutation.mutate();
        return;
      case TABLE_SCREEN_ACTION.REFRESH:
      case TABLE_SCREEN_ACTION.RETRY:
        void templatesQuery.refetch();
        return;
      case TABLE_SCREEN_ACTION.ROW_CLICKED:
        router.push(`/templates/${action.payload.row.id}`);
        return;
      default:
        return;
    }
  };

  const loadError = templatesQuery.isError
    ? `Failed to load templates${templatesQuery.error?.message ? `: ${templatesQuery.error.message}` : ''}. Showing possibly stale rows.`
    : null;
  const errorMessage = [loadError, pageError].filter(Boolean).join(' ');
  const error: TableScreenProps<TemplateRow>['error'] = errorMessage
    ? {
        title: loadError ? 'Could not load templates' : 'Action failed',
        message: errorMessage,
        retryable: Boolean(loadError),
      }
    : undefined;

  return (
    <>
      <TableScreen<TemplateRow>
        title="Templates"
        description="Flow templates compose built-in and your own nodes. Edit here or ship YAML."
        actions={[
          {
            id: TEMPLATE_GALLERY_ACTION_ID.TEMPLATE_NODES,
            label: 'Template nodes',
            icon: <Blocks size={13} />,
            variant: TABLE_SCREEN_HEADER_ACTION_VARIANT.BUTTON,
          },
        ]}
        search={{ value: search, placeholder: 'Search templates…' }}
        toolbar={{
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
              icon: createMutation.isPending ? <Spinner className="size-3.5" /> : <Plus size={13} />,
              variant: TABLE_SCREEN_HEADER_ACTION_VARIANT.BUTTON,
              disabled: createMutation.isPending,
            },
          ],
          showRefresh: true,
          refreshing: templatesQuery.isFetching,
        }}
        columns={columns}
        rows={rows}
        getRowId={templateRowId}
        loading={templatesQuery.isPending}
        error={error}
        emptyMessage="No templates yet. Duplicate a starter or create one."
        rowClickable
        onAction={onTableAction}
      />

      {/* import dialog: file upload / drag-drop + paste; validation problems
          render inside, next to the YAML (A4); explicit Cancel (A5) */}
      <ImportTemplateDialog
        open={importing}
        draft={importDraft}
        onDraftChange={patch => setImportDraft(d => ({ ...d, ...patch }))}
        onClose={() => setImporting(false)}
        onImported={id => router.push(`/templates/${id}`)}
      />

      {/* copy webhook payload (gallery table action): pick repo + harness,
          preview + copy the delivery body (the reserved repo/execution_mode
          keys + the start contract's input params) */}
      <WebhookPayloadDialog
        key={payloadTarget?.id ?? 'none'}
        template={payloadTarget}
        defaultRepoId={typeof payloadTarget?.trigger?.repo_id === 'string' ? payloadTarget.trigger.repo_id : null}
        onClose={() => setPayloadTarget(null)}
      />

      {/* delete confirm (A2): the styled confirm dialog, not the native
          confirm() */}
      <ConfirmDeleteDialog
        open={pendingDelete != null}
        onClose={() => setPendingDelete(null)}
        title={`Delete template "${pendingDelete?.name ?? ''}"?`}
        description="The template and its graph are removed. Instances on running flows snapshot at creation and are unaffected."
        busy={pendingDelete != null && rowBusy(removeMutation, pendingDelete)}
        confirmLabel="Delete template"
        onConfirm={() => pendingDelete && removeMutation.mutate(pendingDelete)}
      />
    </>
  );
}
