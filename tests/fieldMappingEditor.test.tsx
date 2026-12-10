// @vitest-environment jsdom

import '@/tests/setupDom';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FieldMappingEditor } from '@/components/settings/integrations/components/instances/fieldMapping/FieldMappingEditor';
import type { TaskFieldMappingConfig } from '@/modules/taskMapping/types';
import type { LiveTask } from '@/types/tasks';

vi.mock('@/components/shared/Modal', () => {
  const Modal = ({ title, children, footer }: { title: string; children: ReactNode; footer: ReactNode }) => (
    <section>
      <h1>{title}</h1>
      {children}
      {footer}
    </section>
  );
  return { Modal };
});

vi.mock('@/components/ui/toast', () => ({ toast: { add: vi.fn() } }));

vi.mock('@/hooks/api/utils/apiClient', () => ({
  apiGet: vi.fn(),
  apiPatch: vi.fn(async () => ({ ok: true })),
}));

const { toast } = await import('@/components/ui/toast');
const { apiPatch } = await import('@/hooks/api/utils/apiClient');

const instance = { id: 'jri_1', name: 'Acme Jira', baseUrl: 'https://acme.atlassian.net', tokenMasked: '••••abcd' };

const initial: TaskFieldMappingConfig = {
  status: [
    { pattern: 'qa verified', target: 'in_review' },
    { pattern: 'done', target: 'done' },
  ],
  priority: [{ pattern: 'highest', target: 'highest' }],
  issueType: [],
};

const task = (status: string): LiveTask =>
  ({
    type: 'jira',
    id: '1',
    key: 'DEV-1',
    summary: 'Fix feed',
    description: '',
    status,
    issueType: 'Task',
    priority: 'Medium',
    canonicalStatus: 'todo',
    canonicalPriority: 'medium',
    canonicalIssueType: 'task',
    externalUrl: 'https://jira.example/DEV-1',
    parentKey: '',
    fields: {},
    raw: {},
  }) as LiveTask;

const renderEditor = (props: Partial<Parameters<typeof FieldMappingEditor>[0]> = {}) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <FieldMappingEditor
        kind="jira"
        instance={instance}
        isActiveInstance
        initial={initial}
        tasks={[task('Pending Review'), task('done')]}
        tasksPending={false}
        tasksError={false}
        onTasksRetry={() => undefined}
        onClose={() => undefined}
        {...props}
      />
    </QueryClientProvider>
  );
};

const statusSection = () => within(screen.getByRole('region', { name: 'Status' }));

describe('FieldMappingEditor (mapping editor, PR 4)', () => {
  it('renders the stored rules with their order index and canonical targets', () => {
    renderEditor();

    const patterns = screen.getAllByRole('textbox', { name: 'Pattern' });
    expect(patterns.map(input => (input as HTMLInputElement).value)).toEqual(['qa verified', 'done', 'highest']);
    expect(statusSection().getByText('1')).toBeInTheDocument();
    const statusSelects = statusSection().getAllByRole('combobox', { name: 'Canonical value' });
    expect(statusSelects[0]).toHaveTextContent('In review');
    expect(statusSelects[1]).toHaveTextContent('Done');
  });

  it('adds a rule row and removes one', async () => {
    const user = userEvent.setup();
    renderEditor();

    await user.click(statusSection().getByRole('button', { name: 'Add rule' }));
    expect(statusSection().getAllByRole('textbox', { name: 'Pattern' })).toHaveLength(3);

    const removeButtons = statusSection().getAllByRole('button', { name: 'Remove rule' });
    const firstRemove = removeButtons[0];
    if (!firstRemove) throw new Error('expected a Remove rule button');
    await user.click(firstRemove);
    expect(statusSection().getAllByRole('textbox', { name: 'Pattern' })).toHaveLength(2);
    expect((screen.getAllByRole('textbox', { name: 'Pattern' })[0] as HTMLInputElement).value).toBe('done');
  });

  it('reorders rules with the up/down controls', async () => {
    const user = userEvent.setup();
    renderEditor();

    const firstDown = statusSection().getAllByRole('button', { name: 'Move rule down' })[0];
    if (!firstDown) throw new Error('expected a Move rule down button');
    await user.click(firstDown);

    const patterns = screen.getAllByRole('textbox', { name: 'Pattern' });
    expect((patterns[0] as HTMLInputElement).value).toBe('done');
    expect((patterns[1] as HTMLInputElement).value).toBe('qa verified');
  });

  it('shows an inline error for an empty pattern and blocks save', async () => {
    const user = userEvent.setup();
    renderEditor();

    const firstPattern = screen.getAllByRole('textbox', { name: 'Pattern' })[0];
    if (!firstPattern) throw new Error('expected a pattern input');
    await user.clear(firstPattern);

    expect(screen.getByText('Pattern is required')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save rules' })).toBeDisabled();
  });

  it('shows an inline error for an over-long pattern and blocks save', async () => {
    const user = userEvent.setup();
    renderEditor();

    const firstPattern = screen.getAllByRole('textbox', { name: 'Pattern' })[0];
    if (!firstPattern) throw new Error('expected a pattern input');
    await user.type(firstPattern, 'x'.repeat(60));

    expect(screen.getByText('Pattern must be at most 64 characters')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save rules' })).toBeDisabled();
  });

  it('previews a pasted label against the in-editor rules and names the matching rule', async () => {
    const user = userEvent.setup();
    renderEditor();

    await user.type(screen.getByRole('textbox', { name: 'Provider label' }), 'QA Verified');

    const preview = screen.getByRole('region', { name: 'Preview' });
    expect(preview).toHaveTextContent('In review');
    expect(preview).toHaveTextContent('Matches rule 1 ("qa verified")');
  });

  it('reports the no-match fallback for an unmapped preview label', async () => {
    const user = userEvent.setup();
    renderEditor();

    await user.type(screen.getByRole('textbox', { name: 'Provider label' }), 'totally new label');

    expect(screen.getByText(/No rule matched/)).toBeInTheDocument();
  });

  it('offers quick-add for live-feed labels that resolve to unknown', async () => {
    const user = userEvent.setup();
    renderEditor();

    await user.click(screen.getByRole('button', { name: 'Pending Review' }));

    const patterns = statusSection().getAllByRole('textbox', { name: 'Pattern' });
    expect((patterns[patterns.length - 1] as HTMLInputElement).value).toBe('Pending Review');
  });

  it('hides quick-add with a note when the edited instance is not the active one', () => {
    renderEditor({ isActiveInstance: false });

    expect(screen.queryByRole('button', { name: /Pending Review/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Quick-add reflects the active \(first\) instance only/)).toBeInTheDocument();
  });

  it('saves the draft through the PATCH endpoint and fires the staleness toast', async () => {
    const user = userEvent.setup();
    vi.mocked(apiPatch).mockClear();
    const onClose = vi.fn();
    renderEditor({ onClose });

    await user.click(screen.getByRole('button', { name: 'Save rules' }));

    await waitFor(() => expect(apiPatch).toHaveBeenCalledWith('/api/task-instances/jira/jri_1', { fieldMappings: initial }));
    await waitFor(() => expect(toast.add).toHaveBeenCalled());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});