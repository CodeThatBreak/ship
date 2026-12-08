import { describe, expect, it } from 'vitest';
import { ChevronDown, ChevronUp, ChevronsUp, Minus } from 'lucide-react';
import {
  badgeLabel,
  issueTypeStyle,
  priorityBadgeClass,
  priorityIcon,
  priorityStyle,
  statusBadgeClass,
} from './constants/tasks';

describe('task badge styling', () => {
  it('maps issue types to icons and classes', () => {
    expect(issueTypeStyle('Bug').className).toContain('destructive');
    expect(issueTypeStyle('unknown').className).toContain('zinc');
  });

  it('maps status and priority via lookup tables', () => {
    expect(statusBadgeClass('In Progress')).toContain('info');
    expect(statusBadgeClass('Merged')).toContain('success');
    expect(priorityBadgeClass('High')).toContain('destructive');
  });

  it('maps priority to a meter icon', () => {
    expect(priorityIcon('Highest')).toBe(ChevronsUp);
    expect(priorityIcon('Medium')).toBe(ChevronUp);
    expect(priorityIcon('Low')).toBe(ChevronDown);
    expect(priorityIcon('unknown')).toBe(Minus);
  });

  it('keeps priority color and icon from the same lookup', () => {
    expect(priorityStyle('Low').className).toContain('zinc');
    expect(priorityStyle('Low').Icon).toBe(ChevronDown);
  });

  it('trims badge labels and falls back on empty values', () => {
    expect(badgeLabel('  In Progress ', 'Unknown')).toBe('In Progress');
    expect(badgeLabel('   ', 'Unknown')).toBe('Unknown');
    expect(badgeLabel(undefined, 'Unknown')).toBe('Unknown');
  });
});
