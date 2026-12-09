import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TableBodyRow } from '@/components/shared/tableScreen/components/table/BodyRow';
import type { TableScreenColumn } from '@/components/shared/tableScreen/types';

type Row = { id: string; name: string };

const columns: TableScreenColumn<Row>[] = [
  {
    id: 'name',
    header: 'Name',
    cellRenderer: ({ row, rowIndex }) => `${rowIndex}:${row.name}`,
  },
  {
    id: 'id',
    header: 'ID',
    // A cell can render from the whole row, not just its own field.
    cellRenderer: ({ row }) => `${row.id}/${row.name}`,
  },
];

const renderRow = (row: Row, rowIndex: number) =>
  renderToStaticMarkup(
    <table>
      <tbody>
        <TableBodyRow row={row} rowIndex={rowIndex} columns={columns} />
      </tbody>
    </table>
  );

describe('TableScreen cellRenderer', () => {
  it('hands each cell renderer the row and its index', () => {
    const html = renderRow({ id: 'r1', name: 'Ada' }, 2);
    expect(html).toContain('2:Ada');
    expect(html).toContain('r1/Ada');
  });
});
