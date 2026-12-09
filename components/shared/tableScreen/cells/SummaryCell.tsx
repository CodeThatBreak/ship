'use client';
import { EmptyCell } from './EmptyCell';

const DEFAULT_WIDTH = 560;

/**
 * Standard summary/description cell: one truncated medium-weight line
 * (full text in the tooltip). `width` (px) caps the line so it ellipsizes
 * instead of growing the column; it defaults to 560. Prefer setting the
 * width once on the column (`TableScreenColumn.width`) and leaving the
 * cell's own default in place.
 */
export const SummaryCell = ({ value, width }: { value: string; width?: number }) => {
  if (!value) return <EmptyCell />;
  return (
    <div className="min-w-0" style={{ maxWidth: width ?? DEFAULT_WIDTH }}>
      <span title={value} className="block truncate text-[13px] leading-tight font-medium">
        {value}
      </span>
    </div>
  );
};
