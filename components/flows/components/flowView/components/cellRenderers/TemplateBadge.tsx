'use client';
import { Workflow } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { EmptyCell } from '@/components/shared/tableScreen/cells/EmptyCell';

const DEFAULT_WIDTH = 220;

/** The flow's template name as an outlined pill; absent template → empty cell. */
export const TemplateBadge = ({ name, width }: { name?: string | null; width?: number }) => {
  if (!name) return <EmptyCell />;
  return (
    <Badge
      variant="outline"
      title={name}
      className="text-foreground"
      style={{ maxWidth: width ?? DEFAULT_WIDTH }}
    >
      <Workflow size={11} className="text-muted-foreground" />
      <span className="truncate">{name}</span>
    </Badge>
  );
};
