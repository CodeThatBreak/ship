'use client';
import { Badge } from '@/components/ui/badge';
import { scopeOf } from '../../../../constants';

/** A node's scope pill: built-ins are code, library rows are shared,
 *  template-local rows belong to one template's builder. */
export const NodeScopeBadge = ({ isBuiltin, isLocal }: { isBuiltin: boolean; isLocal: boolean }) => {
  const scope = scopeOf({ isBuiltin, isLocal });
  if (scope === 'built-in') return <Badge className="bg-info/10 text-info">built-in</Badge>;
  return <Badge variant="outline">{scope}</Badge>;
};
