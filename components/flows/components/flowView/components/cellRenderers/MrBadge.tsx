'use client';
import { ArrowUpRight, GitMerge } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { EmptyCell } from '@/components/shared/tableScreen/cells/EmptyCell';

/**
 * Merge-request cell: a real link (its own click, not the row's), tinted with
 * the semantic `success` token — the same treatment as the flow header's
 * open-MR button. The wrapper stops propagation so opening the MR never
 * navigates into the flow (the shared actions-cell pattern).
 */
export const MrBadge = ({ mrUrl, mrIid }: { mrUrl?: string; mrIid?: number | null }) => {
  if (!mrUrl) return <EmptyCell />;
  const label = mrIid ? `MR !${mrIid}` : 'MR open';
  return (
    <span className="inline-flex" onClick={e => e.stopPropagation()}>
      <Badge
        variant="outline"
        title="Open merge request"
        className="border-success/30 bg-success/10 text-success tabular-nums hover:bg-success/20"
        render={<a href={mrUrl} target="_blank" rel="noopener noreferrer" />}
      >
        <GitMerge size={11} /> {label} <ArrowUpRight size={11} />
      </Badge>
    </span>
  );
};
