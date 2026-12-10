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
      <SoftPill variant="tinted" className="bg-[#dbeafe] text-[#1d4ed8]" title="In progress" leading={<span data-testid="lead" />}>
        In QA
      </SoftPill>
    );
    expect(screen.getByText('In QA')).toBeInTheDocument();
    expect(screen.getByTestId('lead')).toBeInTheDocument();
    expect(screen.getByTitle('In progress')).toBeInTheDocument();
  });

  it('marks the dashed variant for the unknown state', () => {
    render(<SoftPill variant="dashed" className="text-[#52525b]">?</SoftPill>);
    expect(screen.getByText('?').className).toContain('border-dashed');
  });

  it('drops the fill when filled is false, keeping text classes', () => {
    render(
      <SoftPill variant="tinted" filled={false} className="bg-gray-100 text-gray-600">
        Plain
      </SoftPill>
    );
    const pill = screen.getByText('Plain');
    expect(pill.className).toContain('bg-transparent');
    expect(pill.className).not.toContain('bg-gray-100');
    expect(pill.className).toContain('text-gray-600');
  });
});

describe('MeterBars', () => {
  it('lights the first n bars of the total scale with the active fill', () => {
    const { container } = render(
      <MeterBars total={5} active={3} activeFill="#b45309" inactiveFill="#d4d4d8" title="Medium" />
    );
    const bars = container.querySelectorAll('rect');
    expect(bars).toHaveLength(5);
    expect([...bars].filter(bar => bar.getAttribute('fill') === '#b45309')).toHaveLength(3);
    expect([...bars].filter(bar => bar.getAttribute('fill') === '#d4d4d8')).toHaveLength(2);
  });

  it('clamps the active count to the scale', () => {
    const { container } = render(<MeterBars total={5} active={9} activeFill="#b91c1c" inactiveFill="#d4d4d8" />);
    expect([...container.querySelectorAll('rect')].filter(bar => bar.getAttribute('fill') === '#b91c1c')).toHaveLength(5);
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

  it('renders without the fill when filled is false', () => {
    render(<StatusBadge status="In QA" canonicalStatus={TASK_STATUS.IN_PROGRESS} filled={false} />);
    const pill = screen.getByText('In QA');
    expect(pill.className).toContain('bg-transparent');
    expect(pill.className).not.toContain('bg-blue-900');
    expect(pill.className).toContain('text-blue-200');
  });

  it('renders the dashed unknown pill for an unmapped label', () => {
    render(<StatusBadge status="In QA" canonicalStatus={TASK_STATUS.UNKNOWN} />);
    expect(screen.getByText('In QA').className).toContain('border-dashed');
  });

  it('renders five meter bars for the highest priority', () => {
    const { container } = render(<PriorityBadge priority="Highest" canonicalPriority={TASK_PRIORITY.HIGHEST} />);
    const bars = container.querySelectorAll('rect');
    expect(bars).toHaveLength(5);
    expect([...bars].every(bar => bar.getAttribute('fill') === '#f87171')).toBe(true);
    // the pill's tooltip and the meter's accessible name both name the bucket
    expect(screen.getAllByTitle('Highest')).toHaveLength(2);
  });

  it('renders the issue-type tile with the verbatim label', () => {
    const { container } = render(<TypeBadge issueType="Bug" canonicalIssueType={TASK_ISSUE_TYPE.BUG} />);
    expect(screen.getByText('Bug')).toBeInTheDocument();
    expect(container.querySelector('span.bg-red-600')).not.toBeNull();
  });
});
