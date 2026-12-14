// @vitest-environment jsdom

import '@/tests/setupDom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { NodeOverlayPage } from '@/components/templates/components/templateNodesCatalog/components/NodeOverlayPage';
import type { NodeRow } from '@/types/templates';

vi.mock('@/hooks/fetchJson', () => ({
  fetchJson: vi.fn().mockResolvedValue({}),
  postJson: vi.fn().mockResolvedValue({}),
  errorMessageOf: vi.fn(() => null),
  errorCodeOf: vi.fn(),
}));

vi.mock('@/hooks/api/utils/apiClient', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPatch: vi.fn(),
  apiPut: vi.fn(),
  apiDelete: vi.fn(),
}));

const { apiPost } = await import('@/hooks/api/utils/apiClient');

beforeAll(() => {
  // jsdom has neither IntersectionObserver (scroll-spy) nor scrollIntoView.
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    }
  );
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  vi.mocked(apiPost).mockReset();
  vi.mocked(apiPost).mockResolvedValue({});
});

const wrapper = ({ children }: { children: ReactNode }) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return createElement(QueryClientProvider, { client: queryClient }, children);
};

const storedNode = (overrides: Partial<NodeRow> = {}): NodeRow => ({
  id: 'node_1',
  key: 'summarize-diff',
  name: 'Summarize diff',
  kind: 'agent',
  version: 1,
  description: 'Summarizes a diff',
  icon: null,
  isBuiltin: false,
  config: {},
  templateId: null,
  isLocal: false,
  updatedAt: '2026-01-02T00:00:00.000Z',
  ...overrides,
});

const renderCreatePage = () => {
  const onClose = vi.fn();
  render(<NodeOverlayPage node={null} onClose={onClose} />, { wrapper });
  return { onClose };
};

describe('NodeOverlayPage (node catalog overlay form)', () => {
  it('renders the Identity and Definition sections with their nav entries', () => {
    renderCreatePage();

    expect(screen.getByRole('heading', { name: 'New node' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Identity' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Definition' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^identity$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^definition$/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toBeInTheDocument();
    expect(screen.getByLabelText('Kind')).toBeInTheDocument();
  });

  it('keeps submit disabled until a name is entered, then shows the unsaved pill and nav dot', () => {
    renderCreatePage();

    expect(screen.getByRole('button', { name: /create node/i })).toBeDisabled();
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Summarize diff' } });

    expect(screen.getByRole('button', { name: /create node/i })).toBeEnabled();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(screen.getByText('(modified)')).toBeInTheDocument();
  });

  it('creates the node through the overlay submit and closes on success', async () => {
    const { onClose } = renderCreatePage();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Summarize diff' } });
    fireEvent.click(screen.getByRole('button', { name: /create node/i }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(vi.mocked(apiPost)).toHaveBeenCalledWith(
      '/api/node-templates',
      expect.objectContaining({ name: 'Summarize diff', kind: 'agent' })
    );
  });

  it('renders the edit title with a save submit and no unsaved pill for a stored node', () => {
    const onClose = vi.fn();
    render(<NodeOverlayPage node={storedNode()} onClose={onClose} />, { wrapper });

    expect(screen.getByRole('heading', { name: 'Configure node' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /save node/i })).toBeEnabled();
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('Summarize diff');
  });
});
