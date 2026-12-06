'use client';

import * as React from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';

/** The table's toolbar row: an optional caller-supplied toolbar plus the
 *  global search input when `searchable`. */
export function DataTableToolbar({
  toolbar,
  searchable,
  searchPlaceholder,
  globalFilter,
  onGlobalFilterChange,
}: {
  toolbar?: React.ReactNode;
  searchable: boolean;
  searchPlaceholder: string;
  globalFilter: string;
  onGlobalFilterChange: (value: string) => void;
}) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      {toolbar}
      {searchable && (
        <div className="relative w-full max-w-[260px]">
          <Search
            size={13}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
          />
          <Input
            value={globalFilter}
            onChange={e => onGlobalFilterChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="pl-8 h-8"
          />
        </div>
      )}
    </div>
  );
}
