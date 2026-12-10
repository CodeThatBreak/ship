// @vitest-environment jsdom

import '@/tests/setupDom';
import { fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import { TableScreen } from '@/components/shared/tableScreen/TableScreen';
import { TableGroupRow } from '@/components/shared/tableScreen/components/table/GroupRow';
import { buildGroupedNodes } from '@/components/shared/tableScreen/components/table/utils/groupRows';
import {
  addGroupLevel,
  groupByChangedAction,
  nextAvailableGroupId,
  removeGroupLevel,
  reorderGroupLevel,
  setGroupLevelField,
} from '@/components/shared/tableScreen/components/toolbar/components/groupBy/utils/groupBy';
import type { TableScreenAction } from '@/components/shared/tableScreen/types/action';
import type { TableScreenColumn, TableScreenGroupOption } from '@/components/shared/tableScreen/types';

type Row = { id: string; ticket: string; template: string | null };

const rows: Row[] = [
  { id: 'f1', ticket: 'DEMO-10', template: 'SDLC' },
  { id: 'f2', ticket: 'DEMO-2', template: 'SDLC' },
  { id: 'f3', ticket: 'DEMO-2', template: null },
  { id: 'f4', ticket: 'DEMO-10', template: 'Custom' },
];

const ticketOption: TableScreenGroupOption<Row> = {
  id: 'ticket',
  label: 'Ticket',
  getKey: row => row.ticket,
};

const templateOption: TableScreenGroupOption<Row> = {
  id: 'template',
  label: 'Template',
  getKey: row => row.template,
  emptyLabel: 'No template',
};

const columns: TableScreenColumn<Row>[] = [
  { id: 'id', header: 'ID', cellRenderer: ({ row }) => row.id },
  { id: 'ticket', header: 'Ticket', cellRenderer: ({ row }) => row.ticket },
];

function groupLabels(nodes: ReturnType<typeof buildGroupedNodes<Row>>): string[] {
  return nodes.flatMap(node => (node.kind === 'group' ? [String(node.label)] : []));
}

describe('buildGroupedNodes', () => {
  it('nests groups outer-to-inner with counts and natural key order', () => {
    const nodes = buildGroupedNodes(rows, [ticketOption, templateOption]);

    expect(groupLabels(nodes)).toEqual(['DEMO-2', 'SDLC', 'No template', 'DEMO-10', 'Custom', 'SDLC']);

    const ticketGroups = nodes.filter(node => node.kind === 'group' && node.depth === 0);
    expect(ticketGroups).toMatchObject([
      { label: 'DEMO-2', count: 2 },
      { label: 'DEMO-10', count: 2 },
    ]);

    // Ungrouped (null template) bucket trails its named siblings.
    const rowIds = nodes.flatMap(node => (node.kind === 'row' ? [node.row.id] : []));
    expect(rowIds).toEqual(['f2', 'f3', 'f4', 'f1']);
  });

  it('preserves each row index in the flat input', () => {
    const nodes = buildGroupedNodes(rows, [ticketOption]);
    const indexed = nodes.flatMap(node => (node.kind === 'row' ? [`${node.rowIndex}:${node.row.id}`] : []));
    expect(indexed).toEqual(['1:f2', '2:f3', '0:f1', '3:f4']);
  });

  it('emits only the header for a collapsed group', () => {
    const collapsedId = JSON.stringify(['ticket', 'DEMO-2']);
    const nodes = buildGroupedNodes(rows, [ticketOption, templateOption], new Set([collapsedId]));

    expect(groupLabels(nodes)).toEqual(['DEMO-2', 'DEMO-10', 'Custom', 'SDLC']);
    expect(nodes.flatMap(node => (node.kind === 'row' ? [node.row.id] : []))).toEqual(['f4', 'f1']);
  });

  it('renders flat rows when no level is selected', () => {
    const nodes = buildGroupedNodes(rows, []);
    expect(nodes).toEqual(rows.map((row, rowIndex) => ({ kind: 'row', row, rowIndex })));
  });

  it('includes empty groups from getAllKeys when showEmptyGroups is on', () => {
    const withUniverse: TableScreenGroupOption<Row>[] = [
      { ...ticketOption, getAllKeys: () => ['DEMO-2', 'DEMO-10', 'DEMO-99'] },
      { ...templateOption, getAllKeys: () => ['SDLC', 'Custom', null] },
    ];
    const nodes = buildGroupedNodes(rows, withUniverse, new Set(), true);

    // DEMO-99 has no rows; each ticket still shows all three template groups.
    expect(groupLabels(nodes)).toEqual([
      'DEMO-2',
      'Custom',
      'SDLC',
      'No template',
      'DEMO-10',
      'Custom',
      'SDLC',
      'No template',
      'DEMO-99',
      'Custom',
      'SDLC',
      'No template',
    ]);
    const empty = nodes.filter(node => node.kind === 'group' && node.count === 0);
    expect(empty.length).toBeGreaterThan(0);
    expect(empty.every(node => node.kind === 'group' && node.count === 0)).toBe(true);
  });
});

describe('group-by panel operations', () => {
  const options = [
    { id: 'ticket', label: 'Ticket' },
    { id: 'template', label: 'Template' },
  ];

  it('adds the next unused field as the innermost level', () => {
    expect(nextAvailableGroupId(options, [])).toBe('ticket');
    expect(nextAvailableGroupId(options, ['ticket'])).toBe('template');
    expect(nextAvailableGroupId(options, ['ticket', 'template'])).toBeNull();
    expect(addGroupLevel(options, ['ticket'])).toEqual(['ticket', 'template']);
    expect(addGroupLevel(options, ['ticket', 'template'])).toEqual(['ticket', 'template']);
  });

  it('removes a level, replaces a field in place, and reorders by drag', () => {
    expect(removeGroupLevel(['ticket', 'template'], 0)).toEqual(['template']);
    expect(setGroupLevelField(['ticket'], 0, 'template')).toEqual(['template']);
    expect(reorderGroupLevel(['ticket', 'template'], 0, 1)).toEqual(['template', 'ticket']);
  });

  it('builds the GROUP_BY_CHANGED action with the empty-groups setting', () => {
    expect(groupByChangedAction(['ticket'], true)).toEqual({
      type: TABLE_SCREEN_ACTION.GROUP_BY_CHANGED,
      payload: { groupIds: ['ticket'], showEmptyGroups: true },
    });
  });
});

describe('TableScreen grouping', () => {
  it('renders group header rows above their rows', () => {
    const html = renderToStaticMarkup(
      <TableScreen<Row>
        title="Flows"
        columns={columns}
        rows={rows}
        getRowId={row => row.id}
        grouping={{ options: [ticketOption, templateOption], selectedIds: ['ticket'] }}
        onAction={() => {}}
      />
    );

    expect(html.indexOf('DEMO-2')).toBeLessThan(html.indexOf('f2'));
    expect(html).toContain('aria-label="Group by"');
    // One applied level (ticket) shows the count badge, like the filter badge.
    expect(html).toContain('>1<');
  });

  it('opens the settings popover and edits levels from the group-by panel', async () => {
    const onAction = vi.fn<(action: TableScreenAction<Row>) => void>();
    render(
      <TableScreen<Row>
        title="Flows"
        columns={columns}
        rows={rows}
        getRowId={row => row.id}
        grouping={{ options: [ticketOption, templateOption], selectedIds: ['ticket'] }}
        onAction={onAction}
      />
    );

    fireEvent.click(screen.getByLabelText('Group by'));
    expect(await screen.findByText('Rows nest in this order')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add grouping' }));

    expect(onAction).toHaveBeenCalledWith({
      type: TABLE_SCREEN_ACTION.GROUP_BY_CHANGED,
      payload: { groupIds: ['ticket', 'template'], showEmptyGroups: false },
    });
  });

  it('shows the selected option label, not its id, in the closed select', async () => {
    render(
      <TableScreen<Row>
        title="Flows"
        columns={columns}
        rows={rows}
        getRowId={row => row.id}
        grouping={{ options: [ticketOption, templateOption], selectedIds: ['ticket', 'template'] }}
        onAction={() => {}}
      />
    );

    fireEvent.click(screen.getByLabelText('Group by'));
    await screen.findByText('Rows nest in this order');

    // The trigger displays the label ('Ticket'/'Template'), not the raw id ('ticket'/'template').
    const level1Text = screen.getByLabelText('Grouping level 1 field').textContent ?? '';
    const level2Text = screen.getByLabelText('Grouping level 2 field').textContent ?? '';
    expect(level1Text).toContain('Ticket');
    expect(level1Text).not.toContain('ticket');
    expect(level2Text).toContain('Template');
    expect(level2Text).not.toContain('template');
  });

  it('removes a level and clears grouping from the panel footer', async () => {
    const onAction = vi.fn<(action: TableScreenAction<Row>) => void>();
    render(
      <TableScreen<Row>
        title="Flows"
        columns={columns}
        rows={rows}
        getRowId={row => row.id}
        grouping={{ options: [ticketOption, templateOption], selectedIds: ['ticket', 'template'] }}
        onAction={onAction}
      />
    );

    fireEvent.click(screen.getByLabelText('Group by'));
    await screen.findByText('Rows nest in this order');

    fireEvent.click(screen.getByLabelText('Remove Template grouping'));
    expect(onAction).toHaveBeenCalledWith({
      type: TABLE_SCREEN_ACTION.GROUP_BY_CHANGED,
      payload: { groupIds: ['ticket'], showEmptyGroups: false },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(onAction).toHaveBeenCalledWith({
      type: TABLE_SCREEN_ACTION.GROUP_BY_CHANGED,
      payload: { groupIds: [], showEmptyGroups: false },
    });
  });

  it('changes a level field from the row select', async () => {
    const onAction = vi.fn<(action: TableScreenAction<Row>) => void>();
    render(
      <TableScreen<Row>
        title="Flows"
        columns={columns}
        rows={rows}
        getRowId={row => row.id}
        grouping={{ options: [ticketOption, templateOption], selectedIds: ['ticket'] }}
        onAction={onAction}
      />
    );

    fireEvent.click(screen.getByLabelText('Group by'));
    await screen.findByText('Rows nest in this order');

    fireEvent.pointerDown(screen.getByLabelText('Grouping level 1 field'));
    fireEvent.click(screen.getByLabelText('Grouping level 1 field'));
    const templateOptionEl = await screen.findByRole('option', { name: 'Template' });
    fireEvent.pointerDown(templateOptionEl);
    fireEvent.pointerUp(templateOptionEl);
    fireEvent.click(templateOptionEl);

    expect(onAction).toHaveBeenCalledWith({
      type: TABLE_SCREEN_ACTION.GROUP_BY_CHANGED,
      payload: { groupIds: ['template'], showEmptyGroups: false },
    });
  });

  it('dispatches GROUP_TOGGLED from a group header', () => {
    const onAction = vi.fn<(action: TableScreenAction<Row>) => void>();
    const group = {
      kind: 'group' as const,
      id: JSON.stringify(['ticket', 'DEMO-2']),
      optionId: 'ticket',
      label: 'DEMO-2',
      key: 'DEMO-2',
      depth: 0,
      count: 2,
      collapsed: false,
    };
    render(
      <table>
        <tbody>
          <TableGroupRow group={group} colSpan={2} onAction={onAction} />
        </tbody>
      </table>
    );

    fireEvent.click(screen.getByRole('button', { name: /DEMO-2/ }));

    expect(onAction).toHaveBeenCalledWith({
      type: TABLE_SCREEN_ACTION.GROUP_TOGGLED,
      payload: { groupId: group.id, collapsed: true },
    });
  });
});
