// @vitest-environment jsdom

import '@/tests/setupDom';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ModelSelector } from '@/components/modelSelector/ModelSelector';
import type { ModelsResponse } from '@/components/chat/hooks/useModelCatalog';
import type { CatalogModel, ModelChoice } from '@/types/modelSpec';

const catalogState = vi.hoisted(() => ({
  data: undefined as ModelsResponse | undefined,
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
}));

vi.mock('@/components/chat/hooks/useModelCatalog', () => ({
  useModelCatalog: () => catalogState,
}));

const OPUS: CatalogModel = {
  id: 'claude-opus-5.5',
  displayName: 'Claude Opus 5.5',
  description: 'Complex coding, agents and analysis',
  parameters: [
    {
      id: 'effort',
      displayName: 'Effort',
      values: [
        { value: 'low', displayName: 'Low' },
        { value: 'medium', displayName: 'Medium' },
        { value: 'high', displayName: 'High' },
      ],
    },
    {
      id: 'fast',
      displayName: 'Fast',
      values: [
        { value: 'false', displayName: 'Off' },
        { value: 'true', displayName: 'On' },
      ],
    },
  ],
  variants: [
    {
      displayName: 'Claude Opus 5.5',
      params: [
        { id: 'effort', value: 'medium' },
        { id: 'fast', value: 'false' },
      ],
      isDefault: true,
    },
  ],
};

const GPT: CatalogModel = {
  id: 'gpt-6.1-sol',
  displayName: 'GPT-6.1 Sol',
  description: 'General reasoning across text and images',
};

const catalogData = (overrides: Partial<ModelsResponse> = {}): ModelsResponse => ({
  models: [],
  catalog: [OPUS, GPT],
  source: 'catalog',
  default: 'claude-opus-5.5',
  defaultChoice: { id: 'claude-opus-5.5', params: { effort: 'medium' } },
  ...overrides,
});

const openPicker = () => fireEvent.click(screen.getByRole('button', { name: /^model:/i }));

const renderSelector = (value: ModelChoice | null, onChange = vi.fn()) =>
  render(<ModelSelector value={value} onChange={onChange} />);

beforeEach(() => {
  catalogState.data = catalogData();
  catalogState.isLoading = false;
  catalogState.isError = false;
  catalogState.refetch.mockClear();
});

describe('ModelSelector (standalone, outside chat)', () => {
  it('resolves the account default into the trigger and preselects it in the list', () => {
    renderSelector(null);
    const trigger = screen.getByRole('button', { name: 'Model: Claude Opus 5.5' });
    expect(trigger).toHaveTextContent('Medium');

    openPicker();

    // the model section itself scrolls, with a forced-visible scrollbar
    const modelGroup = screen.getByRole('group', { name: 'Models' });
    expect(modelGroup).toHaveClass('overflow-y-auto');
    expect(modelGroup).toHaveClass('overflow-x-hidden');
    expect(modelGroup.getAttribute('class')).toContain('[&::-webkit-scrollbar-thumb]:bg-foreground/25');

    // models are grouped by provider under a label per group
    expect(screen.getByText('Anthropic')).toBeInTheDocument();
    expect(screen.getByText('OpenAI')).toBeInTheDocument();

    expect(screen.getByRole('menuitemradio', { name: /Claude Opus 5.5/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menuitemradio', { name: /GPT-6.1 Sol/ })).toHaveAttribute('aria-checked', 'false');
    // every model lives in the one scrollable list — no "more models" section
    expect(screen.queryByText(/more models/i)).toBeNull();
  });

  it('picking a model reports just the id (previous params dropped)', () => {
    const onChange = vi.fn();
    renderSelector({ id: 'claude-opus-5.5', params: { effort: 'high' } }, onChange);

    openPicker();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /GPT-6.1 Sol/ }));

    expect(onChange).toHaveBeenCalledWith({ id: 'gpt-6.1-sol' });
  });

  it('shows all of the selected model\'s parameters below the list and saves picks over the current params', () => {
    const onChange = vi.fn();
    renderSelector(null, onChange);

    openPicker();

    // effort is a submenu row (label + current value); opening it lists its
    // values, preselected from the account default choice
    fireEvent.click(screen.getByRole('menuitem', { name: /Effort: Medium/i }));
    expect(document.querySelector('[data-slot="dropdown-menu-sub-content"]')).toHaveClass('w-48');
    expect(screen.getByRole('menuitemradio', { name: 'Medium' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'High' }));
    expect(onChange).toHaveBeenCalledWith({ id: 'claude-opus-5.5', params: { effort: 'high' } });

    // selecting a submenu value closes the menu (menu semantics) — reopen
    // fast mode is a switch; turning it on merges into the same param set
    openPicker();
    expect(screen.getByRole('switch', { name: 'Fast: off' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Fast: off' }));
    expect(onChange).toHaveBeenCalledWith({ id: 'claude-opus-5.5', params: { effort: 'medium', fast: 'true' } });
  });

  it('a model without parameters renders no parameter section', () => {
    const { rerender } = render(
      <ModelSelector value={{ id: 'gpt-6.1-sol' }} onChange={vi.fn()} />
    );

    openPicker();
    expect(screen.queryByText('Effort')).toBeNull();

    rerender(<ModelSelector value={{ id: 'claude-opus-5.5' }} onChange={vi.fn()} />);
    expect(screen.getByText('Effort')).toBeInTheDocument();
  });

  it('previews a boolean param by its label, never the raw "true" (thinking)', () => {
    const thinkingModel: CatalogModel = {
      id: 'claude-thinking',
      displayName: 'Claude Thinking',
      parameters: [
        {
          id: 'thinking',
          displayName: 'Thinking',
          values: [{ value: 'false' }, { value: 'true' }],
        },
      ],
    };
    catalogState.data = catalogData({
      catalog: [thinkingModel],
      default: 'claude-thinking',
      defaultChoice: { id: 'claude-thinking', params: { thinking: 'true' } },
    });
    renderSelector(null);

    const trigger = screen.getByRole('button', { name: 'Model: Claude Thinking' });
    expect(trigger).toHaveTextContent('Thinking');
    expect(trigger.textContent?.toLowerCase()).not.toContain('true');

    openPicker();
    expect(screen.getByRole('switch', { name: 'Thinking: on' })).toBeInTheDocument();
  });

  it('keeps a stored model that is missing from the catalog selectable', () => {
    renderSelector({ id: 'legacy-model' });

    expect(screen.getByRole('button', { name: 'Model: legacy-model' })).toBeInTheDocument();
    openPicker();
    expect(screen.getByRole('menuitemradio', { name: /legacy-model/ })).toBeInTheDocument();
  });

  it('shimmers in the trigger while neither value nor label has loaded', () => {
    catalogState.data = undefined;
    catalogState.isLoading = true;
    renderSelector(null);

    const trigger = screen.getByRole('button', { name: 'Model: loading' });
    expect(trigger.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(trigger.textContent).toBe('');
  });

  it('shimmers instead of flashing the raw id while an explicit pick awaits the catalog', () => {
    catalogState.data = undefined;
    catalogState.isLoading = true;
    renderSelector({ id: 'claude-opus-5.5' });

    const trigger = screen.getByRole('button', { name: 'Model: loading' });
    expect(trigger.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(trigger.textContent).not.toContain('claude-opus-5.5');
  });

  it('shows skeleton rows while the catalog loads', () => {
    catalogState.data = catalogData({ catalog: [] });
    catalogState.isLoading = true;
    renderSelector(null);

    openPicker();
    expect(screen.getByText('Loading models…')).toBeInTheDocument();
  });

  it('shows an error with retry when the catalog fails and no models are available', () => {
    catalogState.data = catalogData({ catalog: [] });
    catalogState.isError = true;
    renderSelector(null);

    openPicker();
    expect(screen.getByText('Models failed to load.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(catalogState.refetch).toHaveBeenCalledTimes(1);
  });

  it('disables the trigger while a save is in flight', () => {
    render(<ModelSelector value={null} onChange={vi.fn()} disabled />);
    expect(screen.getByRole('button', { name: /^model:/i })).toBeDisabled();
  });

  it('shows a × for an explicit pick that clears back to the account default', () => {
    const onChange = vi.fn();
    renderSelector({ id: 'claude-opus-5.5', params: { effort: 'high' } }, onChange);

    fireEvent.click(screen.getByRole('button', { name: 'Clear model selection' }));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('renders no × when nothing explicit is picked (account default resolved)', () => {
    renderSelector(null);
    expect(screen.queryByRole('button', { name: 'Clear model selection' })).toBeNull();
  });

  it('disables the × while a save is in flight', () => {
    render(<ModelSelector value={{ id: 'claude-opus-5.5' }} onChange={vi.fn()} disabled />);
    expect(screen.getByRole('button', { name: 'Clear model selection' })).toBeDisabled();
  });
});
