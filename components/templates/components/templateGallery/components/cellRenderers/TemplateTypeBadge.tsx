'use client';
import { Badge } from '@/components/ui/badge';

/** Built-in vs custom pill: starters are read-only code, custom rows are user-owned. */
export const TemplateTypeBadge = ({ isBuiltin }: { isBuiltin: number }) => {
  if (Boolean(isBuiltin)) return <Badge className="bg-info/10 text-info">built-in</Badge>;
  return <Badge variant="outline">custom</Badge>;
};
