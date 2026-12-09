'use client';
import { Cloud, FlaskConical, FolderGit2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { RUN_MODE, type RunMode } from '@/constants/execution';
import { EmptyCell } from '@/components/shared/tableScreen/cells/EmptyCell';

/** Execution-mode pill (icon + label), tinted only via shadcn theme tokens. Absent mode → empty cell. */
export const ModeBadge = ({ mode }: { mode?: RunMode }) => {
  if (!mode) return <EmptyCell />;
  if (mode === RUN_MODE.LOCAL) {
    return (
      <Badge variant="secondary">
        <FolderGit2 size={11} /> local
      </Badge>
    );
  }
  if (mode === RUN_MODE.DRY_RUN) {
    return (
      <Badge variant="outline" className="border-dashed text-muted-foreground">
        <FlaskConical size={11} /> dry-run
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-muted-foreground">
      <Cloud size={11} /> cloud
    </Badge>
  );
};
