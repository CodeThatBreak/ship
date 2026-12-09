'use client';
import { Badge } from '@/components/ui/badge';

/** The template's runtime trigger label as an outlined pill. */
export const TemplateTriggerBadge = ({ label }: { label: string }) => (
  <Badge variant="outline" className="text-[11px]">
    {label}
  </Badge>
);
