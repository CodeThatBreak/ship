// @vitest-environment jsdom

import '@/tests/setupDom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MeterBars } from '@/components/shared/meter/MeterBars';
import { SoftPill } from '@/components/shared/pill/SoftPill';
import { StatusBadge } from '@/components/tasks/components/tasksView/components/cellRenderers/StatusBadge';
import { PriorityBadge } from '@/components/tasks/components/tasksView/components/cellRenderers/PriorityBadge';
import { TypeBadge } from '@/components/tasks/components/tasksView/components/cellRenderers/TypeBadge';
import { TASK_ISSUE_TYPE, TASK_PRIORITY, TASK_STATUS } from '@/constants/taskCanonical';

describe('SoftPill', () => {
  it('renders the label, leading slot and tooltip', () => {
    render(
      <SoftPill variant="tinted" className="bg-info/10 text-info" title="In progress" leading={<span data-testid="lead" />}>
        In QA
      </SoftPill>
    );
    expect(screen.getByText('In QA')).toBeInTheDocument();
    expect(screen.getByTestId('lead')).toBeInTheDocument();
    expect(screen.getByTitle('In progress')).toBeInTheDocument();
  });

  it('marks the dashed variant for the unknown state', () => {
    render(<SoftPill variant="dashed" className="text-zinc-400">?</SoftPill>);
    expect(screen.getByText('?').className).toContain('border-dashed');
  });
});

describe('MeterBars', () => {
  it('lights the first n bars of the total scale', () => {
    const { container } = render(<MeterBars total={5} active={3} activeClassName="bg-info" title="Medium" />);
    const bars = container.querySelectorAll('span[aria-hidden="true"]');
    expect(bars).toHaveLength(5);
    expect([...bars].filter(bar => bar.className.includes('bg-info'))).toHaveLength(3);
  });

  it('clamps the active count to the scale', () => {
    const { container } = render(<MeterBars total={5} active={9} activeClassName="bg-info" />);
    expect([...container.querySelectorAll('span[aria-hidden="true"]')].filter(bar => bar.className.includes('bg-info'))).toHaveLength(5);
  });
});

describe('task cell renderers (soft pills)', () => {
  it('shows the verbatim provider label with the canonical tint and tooltip', () => {
    render(<StatusBadge status="In QA" canonicalStatus={TASK_STATUS.IN_PROGRESS} />);
    expect(screen.getByText('In QA')).toBeInTheDocument();
    expect(screen.getByTitle('In progress')).toBeInTheDocument();
  });

  it('falls back to the canonical label when the provider label is empty', () => {
    render(<StatusBadge status="" canonicalStatus={TASK_STATUS.BLOCKED} />);
    expect(screen.getByText('Blocked')).toBeInTheDocument();
  });

  it('renders the dashed unknown pill for an unmapped label', () => {
    render(<StatusBadge status="In QA" canonicalStatus={TASK_STATUS.UNKNOWN} />);
    expect(screen.getByText('In QA').className).toContain('border-dashed');
  });

  it('renders five meter bars for the highest priority', () => {
    const { container } = render(<PriorityBadge priority="Highest" canonicalPriority={TASK_PRIORITY.HIGHEST} />);
    expect(container.querySelectorAll('span[aria-hidden="true"]')).toHaveLength(5);
    // the pill's tooltip and the meter's accessible name both name the bucket
    expect(screen.getAllByTitle('Highest')).toHaveLength(2);
  });

  it('renders the issue-type tile with the verbatim label', () => {
    const { container } = render(<TypeBadge issueType="Bug" canonicalIssueType={TASK_ISSUE_TYPE.BUG} />);
    expect(screen.getByText('Bug')).toBeInTheDocument();
    expect(container.querySelector('span.bg-destructive')).not.toBeNull();
  });
});