// @vitest-environment jsdom

import '@/tests/setupDom';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { OverlayFormPage } from '@/components/shared/overlayForm/OverlayFormPage';
import { OverlayFormSection } from '@/components/shared/overlayForm/OverlayFormSection';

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

function renderPage(
  overrides: Partial<Parameters<typeof OverlayFormPage>[0]> = {}
) {
  const onClose = vi.fn();
  const onSubmit = vi.fn();
  render(
    <OverlayFormPage
      title="Repository settings"
      breadcrumb={<span>Repositories / api</span>}
      headerStatus={<span>Unsaved changes</span>}
      navItems={[
        { id: 'repository', label: 'Repository' },
        { id: 'advanced', label: 'Advanced', dirty: true },
      ]}
      submitLabel="Save changes"
      canSubmit
      onClose={onClose}
      onSubmit={onSubmit}
      {...overrides}
    >
      <OverlayFormSection id="repository" title="Repository">
        <p>identity fields</p>
      </OverlayFormSection>
      <OverlayFormSection id="advanced" title="Advanced">
        <p>policy fields</p>
      </OverlayFormSection>
    </OverlayFormPage>
  );
  return { onClose, onSubmit };
}

describe('OverlayFormPage (shared infra)', () => {
  it('renders the header slots, sections, and dirty nav dot', () => {
    renderPage();

    expect(screen.getByRole('heading', { name: 'Repository settings' })).toBeInTheDocument();
    expect(screen.getByText('Repositories / api')).toBeInTheDocument();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(screen.getByText('identity fields')).toBeInTheDocument();
    expect(screen.getByText('(modified)')).toBeInTheDocument();
  });

  it('wires submit/close intents and closes on Escape', () => {
    const { onClose, onSubmit } = renderPage();

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(onSubmit).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('disables submit while the form cannot be submitted', () => {
    renderPage({ canSubmit: false });

    expect(screen.getByRole('button', { name: /save changes/i })).toBeDisabled();
  });

  it('scrolls the target section into view when a nav entry is picked', () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: /advanced/i }));

    expect(document.getElementById('advanced')?.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'start',
    });
  });
});
