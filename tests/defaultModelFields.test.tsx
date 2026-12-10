// @vitest-environment jsdom

import '@/tests/setupDom';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DefaultModelFields } from '@/components/settings/general/components/DefaultModelFields';

vi.mock('@/components/chat/modelSelector/ModelSelector', async () => {
  const React = await import('react');
  const Probe = ({
    value,
    onChange,
  }: {
    value: { id: string; params?: Record<string, string> } | null;
    onChange: (choice: { id: string; params?: Record<string, string> } | null) => void;
  }) =>
    React.createElement(
      'div',
      null,
      React.createElement('output', { 'data-testid': 'selector-value' }, JSON.stringify(value)),
      React.createElement(
        'button',
        {
          type: 'button',
          onClick: () => onChange({ id: 'composer-2.5', params: { fast: 'false', effort: 'high' } }),
        },
        'pick with params'
      )
    );
  return { default: Probe };
});

describe('DefaultModelFields', () => {
  it('hands the stored choice (with params) to the selector and saves param picks', () => {
    const onSave = vi.fn();
    render(
      <DefaultModelFields
        choice={{ id: 'gpt-x', params: { effort: 'low' } }}
        source="catalog"
        onSave={onSave}
      />
    );

    expect(screen.getByTestId('selector-value')).toHaveTextContent('{"id":"gpt-x","params":{"effort":"low"}}');

    fireEvent.click(screen.getByRole('button', { name: 'pick with params' }));
    expect(onSave).toHaveBeenCalledWith({ id: 'composer-2.5', params: { fast: 'false', effort: 'high' } });
  });

  it('Clear saves null (back to the account default) only when a default is stored', () => {
    const onSave = vi.fn();
    const { rerender } = render(<DefaultModelFields choice={{ id: 'gpt-x' }} source="catalog" onSave={onSave} />);

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onSave).toHaveBeenCalledWith(null);

    rerender(<DefaultModelFields choice={null} source="catalog" onSave={onSave} />);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    expect(screen.getByTestId('selector-value')).toHaveTextContent('null');
  });
});
