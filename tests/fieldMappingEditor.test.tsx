// @vitest-environment jsdom

import '@/tests/setupDom';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FieldMappingEditor } from '@/components/settings/integrations/components/instances/fieldMapping/FieldMappingEditor';
import { useFieldMappingDraft } from '@/components/settings/integrations/hooks/useFieldMappingDraft';
import type { TaskFieldMappingConfig } from '@/modules/taskMapping/types';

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

const renderEditor = (props: Partial<Parameters<typeof FieldMappingEditor>[0]> = {}) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <FieldMappingEditor kind="jira" instance={instance} initial={initial} onClose={() => undefined} {...props} />
    </QueryClientProvider>
  );
};

const statusSection = () => within(screen.getByRole('region', { name: 'Status' }));
const prioritySection = () => within(screen.getByRole('region', { name: 'Priority' }));

describe('FieldMappingEditor (mapping editor, PR 4)', () => {
  it('renders the stored rules per field-kind tab with their order index and canonical targets', async () => {
    const user = userEvent.setup();
    renderEditor();

    const patterns = statusSection().getAllByRole('textbox', { name: 'Pattern' });
    expect(patterns.map(input => (input as HTMLInputElement).value)).toEqual(['qa verified', 'done']);
    expect(statusSection().getByText('1')).toBeInTheDocument();
    const statusSelects = statusSection().getAllByRole('combobox', { name: 'Canonical value' });
    expect(statusSelects[0]).toHaveTextContent('In review');
    expect(statusSelects[1]).toHaveTextContent('Done');

    await user.click(screen.getByRole('tab', { name: 'Priority' }));
    const priorityPatterns = prioritySection().getAllByRole('textbox', { name: 'Pattern' });
    expect(priorityPatterns.map(input => (input as HTMLInputElement).value)).toEqual(['highest']);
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

  it('renders a drag grip per rule row (the reorder activator)', () => {
    renderEditor();

    expect(statusSection().getByRole('button', { name: 'Drag to reorder rule 1' })).toBeInTheDocument();
    expect(statusSection().getByRole('button', { name: 'Drag to reorder rule 2' })).toBeInTheDocument();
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

describe('useFieldMappingDraft reorderRule (drag-and-drop reorder)', () => {
  it('moves a rule to the dropped position and ignores no-op moves', () => {
    const { result } = renderHook(() => useFieldMappingDraft(initial));

    act(() => result.current.reorderRule('status', 0, 1));
    expect(result.current.config.status.map(rule => rule.pattern)).toEqual(['done', 'qa verified']);

    act(() => result.current.reorderRule('status', 1, 1));
    expect(result.current.config.status.map(rule => rule.pattern)).toEqual(['done', 'qa verified']);

    act(() => result.current.reorderRule('status', 0, 5));
    expect(result.current.config.status.map(rule => rule.pattern)).toEqual(['done', 'qa verified']);
  });
});