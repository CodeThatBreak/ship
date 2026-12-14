'use client';
import { Pencil, Trash2 } from 'lucide-react';
import { DataTableActionsCell } from '@/components/shared/dataTable/DataTableActionsCell';
import type { DataTableAction } from '@/components/shared/dataTable/types';
import { EmptyCell } from '@/components/shared/tableScreen/cells/EmptyCell';
import type { TableScreenColumn } from '@/components/shared/tableScreen/types';
import type { Repo } from '@/components/settings/context';
import { RepoBranchBadge } from '../components/cellRenderers/RepoBranchBadge';
import { RepoLocalStatusBadge } from '../components/cellRenderers/RepoLocalStatusBadge';
import { RepoNameCell } from '../components/cellRenderers/RepoNameCell';
import { REPOSITORIES_ACTION } from '../constants/action';
import { tildePath } from '../paths';
import type { RepositoriesAction } from '../types/action';

/**
 * Row actions for one repo row — the actions cell renders Edit upfront
 * (icon-only) and pushes Remove into the ⋯ menu as destructive. Every
 * intent dispatches through the shared `onAction`.
 */
function repoRowActions(
  r: Repo,
  onAction: (action: RepositoriesAction) => void,
  disabled: { deleteDisabled: boolean }
): DataTableAction<Repo>[] {
  return [
    {
      label: 'Edit repo',
      icon: <Pencil size={13} />,
      onSelect: () => onAction({ type: REPOSITORIES_ACTION.EDIT, payload: { repo: r } }),
    },
    {
      label: 'Remove repo',
      icon: <Trash2 size={13} />,
      destructive: true,
      disabled: disabled.deleteDisabled,
      onSelect: () => onAction({ type: REPOSITORIES_ACTION.REQUEST_DELETE, payload: { repo: r } }),
    },
  ];
}

/**
 * Column contract for the repositories table: Repository | Cloud URL |
 * Local path | Branch | Checkout | actions. Repo-specific renderers live
 * in `../components/cellRenderers`; the mono path cells render inline
 * (tilde-collapsed local path, full value in the tooltip). Row actions
 * render through the shared actions cell. All intents dispatch through
 * the screen's single `onAction`.
 */
export function repoColumns(
  onAction: (action: RepositoriesAction) => void,
  options: { serverHome: string; deleteDisabled: boolean }
): TableScreenColumn<Repo>[] {
  const { serverHome, deleteDisabled } = options;
  return [
    {
      id: 'name',
      header: 'Repository',
      skeletonClassName: 'w-56',
      cellRenderer: ({ row: r }) => <RepoNameCell name={r.name} />,
    },
    {
      id: 'cloudUrl',
      header: 'Cloud URL',
      skeletonClassName: 'w-64',
      cellRenderer: ({ row: r }) => (
        <p title={r.cloudUrl} className="m-0 max-w-[420px] truncate font-mono text-[12px] text-muted-foreground">
          {r.cloudUrl}
        </p>
      ),
    },
    {
      id: 'localPath',
      header: 'Local path',
      skeletonClassName: 'w-48',
      cellRenderer: ({ row: r }) => {
        if (!r.localPath) return <EmptyCell />;
        const displayPath = tildePath(r.localPath, serverHome);
        return (
          <p title={displayPath} className="m-0 max-w-[320px] truncate font-mono text-[12px] text-muted-foreground">
            {displayPath}
          </p>
        );
      },
    },
    {
      id: 'branch',
      header: 'Branch',
      skeletonClassName: 'w-24',
      cellRenderer: ({ row: r }) => <RepoBranchBadge defaultBranch={r.defaultBranch} />,
    },
    {
      id: 'checkout',
      header: 'Checkout',
      skeletonClassName: 'w-24',
      cellRenderer: ({ row: r }) => (
        <RepoLocalStatusBadge localPath={r.localPath} localPathExists={r.localPathExists} />
      ),
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      headerClassName: 'w-px',
      cellClassName: 'text-right',
      skeletonClassName: 'w-8',
      cellRenderer: ({ row: r }) => (
        <DataTableActionsCell
          row={r}
          actions={repoRowActions(r, onAction, { deleteDisabled })}
          primaryIconOnly
        />
      ),
    },
  ];
}
