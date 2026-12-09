import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WorktreeBadge } from '@/components/flows/components/flowView/components/cellRenderers/WorktreeBadge';

describe('WorktreeBadge', () => {
  it('renders a DB-backed branch before live worktree metrics arrive', () => {
    const html = renderToStaticMarkup(createElement(WorktreeBadge, { branch: 'bugfix/task-1' }));

    expect(html).toContain('bugfix/task-1');
    expect(html).not.toContain('unavailable');
    expect(html).not.toContain('clean');
  });

  it('adds live metrics when a registered status is available', () => {
    const html = renderToStaticMarkup(
      createElement(WorktreeBadge, {
        branch: 'bugfix/task-1',
        status: {
          path: '/worktrees/flow-1',
          registered: true,
          dirty: true,
          ahead: 2,
          behind: 3,
          pushed: false,
        },
      })
    );

    expect(html).toContain('bugfix/task-1');
    expect(html).toContain('↑2');
    expect(html).toContain('↓3');
    expect(html).toContain('uncommitted changes');
  });
});
