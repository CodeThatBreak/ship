import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { flowColumns } from '@/components/flows/components/flowView/utils/flowColumns';
import type { FlowSummary } from '@/types/flows';

const flow: FlowSummary = {
  id: 'flw_1',
  taskId: 'tsk_1',
  name: 'DEV-1 flow',
  status: 'active',
  taskKey: 'DEV-1',
  taskSummary: 'Do the thing',
  mrUrl: 'https://gitlab.example.com/a/b/-/merge_requests/7',
  mrIid: 7,
  executionMode: 'local',
  worktreeBranch: 'bugfix/dev-1-abc123',
  templateName: 'SDLC loop',
};

const columns = flowColumns({}, () => {}, { deleteDisabled: false, finishDisabled: false });
const byId = (id: string) => columns.find(c => c.id === id);
const render = (id: string, f: FlowSummary = flow) =>
  renderToStaticMarkup(byId(id)?.cellRenderer({ row: f, rowIndex: 0 }) ?? null);

describe('flowColumns', () => {
  it('orders columns as ID (ticket) | Description | Template | … | MR', () => {
    expect(columns.map(c => c.id)).toEqual([
      'id',
      'description',
      'template',
      'status',
      'mode',
      'worktree',
      'mr',
      'actions',
    ]);
  });

  it('sets the Description column width as a number on the column, not in every cell', () => {
    expect(byId('description')?.width).toBe(560);
    expect(render('description')).toContain('max-width:560px');
  });

  it('moves the ticket into the ID column and the summary into Description', () => {
    expect(render('id')).toContain('DEV-1');
    expect(render('description')).toContain('Do the thing');
  });

  it('renders the template name, degrading to the empty cell when absent', () => {
    expect(render('template')).toContain('SDLC loop');
    expect(render('template', { ...flow, templateName: null })).toContain('—');
  });

  it('renders the MR as a themed link labelled with its IID', () => {
    const html = render('mr');
    expect(html).toContain('href="https://gitlab.example.com/a/b/-/merge_requests/7"');
    expect(html).toContain('MR !7');
    expect(html).toContain('success');
    expect(render('mr', { ...flow, mrUrl: undefined })).toContain('—');
  });

  it('renders the upfront Open row action', () => {
    expect(render('actions')).toContain('Open');
  });

  it('uses shadcn theme tokens only — no raw palette or pulsing dot', () => {
    const html = columns.map(c => render(c.id)).join('');
    expect(html).not.toContain('animate-pulse');
    expect(html).not.toMatch(/\b(violet|zinc)-\d/);
    expect(html).not.toContain('shadow-success');
  });
});
