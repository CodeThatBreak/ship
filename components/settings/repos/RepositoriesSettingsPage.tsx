'use client';
/**
 * Settings → Repositories — the page's island. The page's Server Component
 * prefetches the repo list into TanStack Query; data lives in
 * `useReposQuery` (fetching rows); state and actions live in
 * `useRepositoriesState` (search, the add/edit form, save/remove
 * mutations, the open dialog) — and every consumer here (table chrome,
 * columns, overlay) only dispatches through its single `onAction`, which
 * also accepts the table intents. Rows render through the shared
 * `TableScreen`; the add/edit and remove dialogs render in the overlay.
 */
import { useCallback, useMemo } from 'react';
import { Plus } from 'lucide-react';
import { TableScreen } from '@/components/shared/tableScreen/TableScreen';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import { TABLE_SCREEN_HEADER_ACTION_VARIANT } from '@/components/shared/tableScreen/components/header/constants/header';
import type { Repo } from '@/types/repos';
import { useReposQuery } from '../hooks/useReposQuery';
import { ReposEmpty } from './components/ReposEmpty';
import { RepositoriesOverlay } from './components/RepositoriesOverlay';
import { REPOSITORY_ACTION_ID } from './constants/action';
import { useRepositoriesState } from './hooks/useRepositoriesState';
import { repoColumns } from './utils/repoColumns';
import { reposTableError } from './utils/reposTableError';
import { visibleRepos } from './utils/repoRows';

const repoRowId = (r: Repo) => r.id;

export function RepositoriesSettingsPage() {
  const { repos, serverHome, isPending, refreshing, errorMessage, refreshAll } = useReposQuery();

  const { search, dialog, editor, deleteDisabled, actionError, onAction } = useRepositoriesState({ refreshAll });

  const rows = useMemo(() => visibleRepos(repos, search), [repos, search]);

  const error = useMemo(
    () => reposTableError({ listError: errorMessage, actionError }),
    [errorMessage, actionError]
  );

  const columns = useMemo(
    () => repoColumns(onAction, { serverHome, deleteDisabled }),
    [onAction, serverHome, deleteDisabled]
  );

  const toolbar = useMemo(
    () => ({
      actions: [
        {
          id: REPOSITORY_ACTION_ID.ADD_REPO,
          label: 'Add repo',
          icon: <Plus size={13} />,
          variant: TABLE_SCREEN_HEADER_ACTION_VARIANT.BUTTON,
        },
      ],
      showRefresh: true,
      refreshing,
    }),
    [refreshing]
  );

  const onAddRepo = useCallback(() => {
    onAction({
      type: TABLE_SCREEN_ACTION.TOOLBAR_ACTION_CLICKED,
      payload: { actionId: REPOSITORY_ACTION_ID.ADD_REPO },
    });
  }, [onAction]);

  const emptyMessage = search ? `No repositories match "${search}".` : 'No repositories yet.';

  return (
    <>
      <TableScreen<Repo>
        title="Repositories"
        description="The repos flows run against. Cloud URLs, local paths and worktree setup policies."
        search={{ value: search, placeholder: 'Search repositories…' }}
        toolbar={toolbar}
        columns={columns}
        rows={rows}
        getRowId={repoRowId}
        loading={isPending}
        error={error}
        emptyMessage={emptyMessage}
        emptyState={repos.length === 0 ? <ReposEmpty onAdd={onAddRepo} /> : undefined}
        rowClickable
        onAction={onAction}
      />

      <RepositoriesOverlay dialog={dialog} editor={editor} onAction={onAction} />
    </>
  );
}
