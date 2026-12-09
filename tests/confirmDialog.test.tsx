// @vitest-environment jsdom

import '@/tests/setupDom';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';

function renderDialog(overrides: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  render(
    <ConfirmDialog
      open
      title="Delete flow for DEV-1?"
      description="This cannot be undone."
      confirmLabel="Delete flow"
      onConfirm={onConfirm}
      onClose={onClose}
      {...overrides}
    />
  );
  return { onConfirm, onClose };
}

describe('ConfirmDialog (shared infra)', () => {
  it('disables Cancel and Confirm while busy', () => {
    renderDialog({ busy: true });

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /delete flow/i })).toBeDisabled();
  });

  it('enables both actions when idle and wires confirm/close intents', () => {
    const { onConfirm, onClose } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: /delete flow/i }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the in-dialog error message', () => {
    renderDialog({ errorMessage: 'a node is still running' });

    expect(screen.getByRole('alert')).toHaveTextContent('a node is still running');
  });
});
