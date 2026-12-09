// @vitest-environment jsdom

import '@/tests/setupDom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BranchCell } from '@/components/flows/components/flowView/components/cellRenderers/BranchCell';
import { RUN_MODE } from '@/constants/execution';

describe('BranchCell', () => {
  it('renders the persisted branch for local flows', () => {
    render(<BranchCell executionMode={RUN_MODE.LOCAL} worktreeBranch="bugfix/task-1" />);

    expect(screen.getByText('bugfix/task-1')).not.toBeNull();
    expect(screen.getByTitle('bugfix/task-1')).not.toBeNull();
  });

  it('renders the empty cell for non-local flows, absent mode, and local flows without a branch', () => {
    const { rerender } = render(<BranchCell executionMode={RUN_MODE.CLOUD} worktreeBranch="bugfix/task-1" />);
    expect(screen.getByText('—')).not.toBeNull();

    rerender(<BranchCell worktreeBranch="bugfix/task-1" />);
    expect(screen.getByText('—')).not.toBeNull();

    rerender(<BranchCell executionMode={RUN_MODE.LOCAL} worktreeBranch={null} />);
    expect(screen.getByText('—')).not.toBeNull();
  });
});
