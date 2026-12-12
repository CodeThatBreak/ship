'use client';
import { GitBranch } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

/** The repo's default branch (worktrees start from it). */
export const RepoBranchBadge = ({ defaultBranch }: { defaultBranch: string }) => {
  return (
    <Badge variant="outline" className="font-mono text-[10.5px]">
      <GitBranch size={10} /> {defaultBranch}
    </Badge>
  );
};
