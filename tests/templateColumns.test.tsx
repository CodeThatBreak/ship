// @vitest-environment jsdom

import '@/tests/setupDom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { templateColumns } from '@/components/templates/components/templateGallery/utils/templateColumns';
import type { TemplateRow } from '@/types/templates';

const template: TemplateRow = {
  id: 'tpl_1',
  name: 'SDLC loop',
  description: 'Plan, build, review, resolve.',
  version: 1,
  isBuiltin: 1,
  trigger: { type: 'manual' },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  nodeCount: 3,
};

const columns = templateColumns(() => {}, { duplicateDisabled: false, deleteDisabled: false });
const byId = (id: string) => columns.find(c => c.id === id);
const renderCell = (id: string, t: TemplateRow = template) =>
  render(<>{byId(id)?.cellRenderer({ row: t, rowIndex: 0 })}</>);

describe('templateColumns', () => {
  it('orders columns as Template | Description | Type | Trigger | Nodes | Updated | actions', () => {
    expect(columns.map(c => c.id)).toEqual(['name', 'description', 'type', 'trigger', 'nodes', 'updated', 'actions']);
  });

  it('gives every column an explicit width so narrowing the rows cannot resize them', () => {
    // The shared table is auto-layout: a width-less column sizes from its
    // widest visible cell, so a search that empties the table would shrink
    // it to its header label. Explicit widths pin the proportions.
    expect(columns.map(column => [column.id, column.width])).toEqual([
      ['name', 320],
      ['description', 560],
      ['type', 120],
      ['trigger', 152],
      ['nodes', 112],
      ['updated', 144],
      ['actions', 96],
    ]);
  });

  it('sets the Description width as a number on the column, not in every cell', () => {
    expect(byId('description')?.width).toBe(560);
    renderCell('description');
    expect(screen.getByText('Plan, build, review, resolve.').parentElement).toHaveStyle({ maxWidth: '560px' });
  });

  it('renders the description through the standard summary cell', () => {
    renderCell('description');
    const summary = screen.getByText('Plan, build, review, resolve.');
    expect(summary).toBeInTheDocument();
    expect(summary).toHaveAttribute('title', 'Plan, build, review, resolve.');
    expect(summary.className).toContain('truncate');
    expect(summary.className).toContain('font-medium');
  });

  it('degrades an absent description to the empty cell', () => {
    renderCell('description', { ...template, description: null });
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});
