'use client';
import { FolderGit2 } from 'lucide-react';

/** The repo's name with the registry's folder-git glyph (the card's icon square, table-sized). */
export const RepoNameCell = ({ name }: { name: string }) => {
  return (
    <div className="min-w-[180px] max-w-[320px]">
      <div className="flex min-w-0 items-center gap-2">
        <span className="inline-grid size-6 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          <FolderGit2 size={12} />
        </span>
        <span title={name} className="truncate text-[13px] font-medium">
          {name}
        </span>
      </div>
    </div>
  );
};
