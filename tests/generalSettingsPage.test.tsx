// @vitest-environment jsdom

import '@/tests/setupDom';
import { fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { GeneralSettingsPage } from '@/components/settings/general/GeneralSettingsPage';
import { TooltipProvider } from '@/components/ui/tooltip';
import { GENERAL_FORM_SECTION_ID } from '@/components/settings/general/constants';
import type { Settings } from '@/types/settings';

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));

vi.mock('next/navigation', () => ({
  usePathname: () => '/settings',
}));

vi.mock('@/components/settings/hooks/useSettingsQuery', () => ({
  useSettingsQuery: () => ({
    settings: {
      harnesses: [
        {
          key: 'cursor',
          label: 'Cursor',
          modes: [
            { value: 'cloud', label: 'Cloud', configured: true },
            { value: 'local', label: 'Local', configured: true },
          ],
        },
      ],
      defaultHarness: 'cursor',
      defaultExecutionMode: 'cloud',
      defaultModel: '',
      localAgent: { force: true, sandbox: false, timeoutMs: 1000 },
      secrets: ['SLACK_WEBHOOK'],
      httpAllowlist: ['hooks.slack.com'],
      status: {
        cursorApiKeySet: true,
        localAgentConfigured: true,
        gitHosts: { gitlab: true },
        taskProviders: { jira: true },
      },
    } satisfies Settings,
    isPending: false,
    isError: false,
    errorMessage: null,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/components/chat/hooks/useModels', () => ({
  useModels: () => ({ source: 'catalog', models: [], catalog: [], default: null, defaultChoice: null }),
}));

vi.mock('@/components/settings/general/hooks/usePatchSettings', () => ({
  usePatchSettings: () => ({ mutate, isPending: false }),
}));

vi.mock('@/components/modelSelector/ModelSelector', async () => {
  const React = await import('react');
  const Probe = ({
    onChange,
  }: {
    value: { id: string; params?: Record<string, string> } | null;
    onChange: (choice: { id: string; params?: Record<string, string> } | null) => void;
  }) =>
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: () => onChange({ id: 'composer-2.5', params: { fast: 'false', effort: 'high' } }),
      },
      'pick with params'
    );
  return { ModelSelector: Probe };
});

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
  mutate.mockClear();
});

const renderPage = () => render(createElement(TooltipProvider, null, createElement(GeneralSettingsPage)));

describe('GeneralSettingsPage (page-adapted overlay form)', () => {
  it('renders the three overlay sections with their nav rail entries', () => {
    renderPage();

    expect(screen.getByRole('heading', { name: 'Status' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Agent execution' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Custom nodes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^status$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^agent execution$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^custom nodes$/i })).toBeInTheDocument();
    expect(document.getElementById(GENERAL_FORM_SECTION_ID.STATUS)).toBeInTheDocument();
    expect(document.getElementById(GENERAL_FORM_SECTION_ID.EXECUTION)).toBeInTheDocument();
    expect(document.getElementById(GENERAL_FORM_SECTION_ID.CUSTOM_NODES)).toBeInTheDocument();
  });

  it('has no submit footer or unsaved-changes state — fields save immediately', () => {
    renderPage();

    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save settings|save changes/i })).not.toBeInTheDocument();
  });

  it('scrolls the target section into view when a nav entry is picked', () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: /^custom nodes$/i }));

    expect(document.getElementById(GENERAL_FORM_SECTION_ID.CUSTOM_NODES)?.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'start',
    });
  });

  it('auto-saves a model pick through the settings PATCH (no draft submit)', () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'pick with params' }));

    expect(mutate).toHaveBeenCalledWith(
      { defaultModel: 'composer-2.5[fast=false,effort=high]' },
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) })
    );
  });

  it('keeps the allowlist local save: editing the list surfaces its Save button', () => {
    renderPage();

    expect(screen.queryByRole('button', { name: /save allowlist/i })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('HTTP allowlist'), {
      target: { value: 'hooks.slack.com\napi.github.com' },
    });

    expect(screen.getByRole('button', { name: /save allowlist/i })).toBeInTheDocument();
  });
});
