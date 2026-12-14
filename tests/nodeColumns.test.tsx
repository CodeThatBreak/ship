// @vitest-environment jsdom

import '@/tests/setupDom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { nodeColumns } from '@/components/templates/components/templateNodesCatalog/utils/nodeColumns';
import type { NodeRow } from '@/types/templates';

const node: NodeRow = {
  id: 'ndl_1',
  key: 'plan',
  name: 'Plan',
  kind: 'agent',
  version: 1,
  description: 'Draft the plan.',
  icon: null,
  isBuiltin: true,
  config: {},
  templateId: null,
  isLocal: false,
  updatedAt: '2026-01-02T00:00:00.000Z',
};

const columns = nodeColumns(() => {}, { deleteDisabled: false });
const byId = (id: string) => columns.find(c => c.id === id);
const renderCell = (id: string, n: NodeRow = node) => render(<>{byId(id)?.cellRenderer({ row: n, rowIndex: 0 })}</>);

describe('nodeColumns', () => {
  it('orders columns as Node | Description | Kind | Scope | Updated | actions', () => {
    expect(columns.map(c => c.id)).toEqual(['name', 'description', 'kind', 'scope', 'updated', 'actions']);
  });

  it('gives every column an explicit width so narrowing the rows cannot resize them', () => {
    // The shared table is auto-layout: a width-less column sizes from its
    // widest visible cell, so a search that empties the table would shrink
    // it to its header label. Explicit widths pin the proportions.
    expect(columns.map(column => [column.id, column.width])).toEqual([
      ['name', 320],
      ['description', 560],
      ['kind', 112],
      ['scope', 152],
      ['updated', 160],
      ['actions', 96],
    ]);
  });

  it('sets the Description width as a number on the column, not in every cell', () => {
    expect(byId('description')?.width).toBe(560);
    renderCell('description');
    expect(screen.getByText('Draft the plan.').parentElement).toHaveStyle({ maxWidth: '560px' });
  });

  it('renders the description through the standard summary cell', () => {
    renderCell('description');
    const summary = screen.getByText('Draft the plan.');
    expect(summary).toBeInTheDocument();
    expect(summary).toHaveAttribute('title', 'Draft the plan.');
    expect(summary.className).toContain('truncate');
    expect(summary.className).toContain('font-medium');
  });

  it('degrades an absent description to the empty cell', () => {
    renderCell('description', { ...node, description: null });
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});
