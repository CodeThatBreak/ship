import type { ReactNode } from 'react';
import { TableCell, TableRow } from '@/components/ui/table';

/** The full-width placeholder row when the table has nothing to render. */
export function TableEmptyRow({ colSpan, message }: { colSpan: number; message: ReactNode }) {
  return (
    <TableRow>
      <TableCell colSpan={colSpan} className="h-28 text-center text-[13px] text-muted-foreground">
        {message}
      </TableCell>
    </TableRow>
  );
}
