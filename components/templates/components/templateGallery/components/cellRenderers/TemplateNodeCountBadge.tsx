'use client';
import { Badge } from '@/components/ui/badge';
import { nodeCountLabel } from '../../utils/templateRows';

/** The template's node count as an outlined pill ("3 nodes"). */
export const TemplateNodeCountBadge = ({ nodeCount }: { nodeCount: number }) => (
  <Badge variant="outline" className="text-[11px]">
    {nodeCountLabel(nodeCount)}
  </Badge>
);
