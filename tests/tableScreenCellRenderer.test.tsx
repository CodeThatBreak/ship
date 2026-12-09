// @vitest-environment jsdom

import '@/tests/setupDom';
import { fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import { TableBodyRow } from '@/components/shared/tableScreen/components/table/BodyRow';
import type { TableScreenAction } from '@/components/shared/tableScreen/types/action';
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

  it('dispatches ROW_CLICKED with the row when rowClickable', () => {
    const onAction = vi.fn<(action: TableScreenAction<Row>) => void>();
    const row: Row = { id: 'r1', name: 'Ada' };
    render(
      <table>
        <tbody>
          <TableBodyRow row={row} rowIndex={0} columns={columns} rowClickable onAction={onAction} />
        </tbody>
      </table>
    );

    fireEvent.click(screen.getByText('0:Ada'));

    expect(onAction).toHaveBeenCalledWith({ type: TABLE_SCREEN_ACTION.ROW_CLICKED, payload: { row } });
  });

  it('does not dispatch on row click when not rowClickable', () => {
    const onAction = vi.fn<(action: TableScreenAction<Row>) => void>();
    render(
      <table>
        <tbody>
          <TableBodyRow row={{ id: 'r1', name: 'Ada' }} rowIndex={0} columns={columns} onAction={onAction} />
        </tbody>
      </table>
    );

    fireEvent.click(screen.getByText('0:Ada'));

    expect(onAction).not.toHaveBeenCalled();
  });
});
