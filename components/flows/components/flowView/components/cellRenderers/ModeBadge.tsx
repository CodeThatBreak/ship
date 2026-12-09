'use client';
import { Cloud, FlaskConical, FolderGit2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { RUN_MODE } from '@/constants/execution';
import { EXECUTION_MODE_LOCAL } from '../../../../constants/execution';

/** Execution-mode pill (icon + label), tinted only via shadcn theme tokens. */
export const ModeBadge = ({ mode }: { mode?: string }) => {
  if (mode === EXECUTION_MODE_LOCAL) {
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
