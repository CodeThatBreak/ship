'use client';
import { CheckCircle2, XCircle } from 'lucide-react';
import { EmptyCell } from '@/components/shared/tableScreen/cells/EmptyCell';
import { Badge } from '@/components/ui/badge';
import { REPO_BADGE } from '../../constants';

/** The local-checkout probe for one row: ready, missing, or absent (a
 *  cloud-only repo has no local path to probe). */
export const RepoLocalStatusBadge = ({
  localPath,
  localPathExists,
}: {
  localPath: string | null;
  localPathExists?: boolean;
}) => {
  if (!localPath) return <EmptyCell />;
  if (localPathExists) {
    return (
      <Badge className="bg-success/10 text-success">
        <CheckCircle2 size={11} /> {REPO_BADGE.LOCAL_READY}
      </Badge>
    );
  }
  return (
    <Badge variant="destructive">
      <XCircle size={11} /> {REPO_BADGE.LOCAL_MISSING}
    </Badge>
  );
};
