'use client';
import { fmtDate } from '@/lib/format';

/** Version + date in one quiet cell — a whole column of repeated "v1" is
 *  noise; keep the updatedAt ordering the catalog sorts by. */
export const NodeUpdatedCell = ({ version, updatedAt }: { version: number; updatedAt: string }) => {
  const date = fmtDate(updatedAt);
  return (
    <span className="text-[12px] text-muted-foreground tabular-nums whitespace-nowrap">
      v{version}
      {date ? ` · ${date}` : ''}
    </span>
  );
};
