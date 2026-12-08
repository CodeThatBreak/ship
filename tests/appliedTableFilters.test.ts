import { describe, expect, it, vi } from 'vitest';
import { buildAppliedFilters, countAppliedFilters } from '@/components/shared/tableScreen/components/toolbar/components/filter/utils/filter';
import type { TableFilterGroup } from '@/components/shared/tableScreen/components/toolbar/components/filter/types/filter';

const group = (overrides: Partial<TableFilterGroup> = {}): TableFilterGroup => ({
  id: 'status',
  label: 'Status',
  options: [
    { id: 'running', label: 'Running', checked: false, onToggle: vi.fn() },
    { id: 'done', label: 'Done', checked: false, onToggle: vi.fn() },
  ],
  ...overrides,
});

describe('applied table filters', () => {
  it('renders no chip for a group with nothing checked', () => {
    expect(buildAppliedFilters([group()])).toEqual([]);
  });

  it('collapses a multi-value group into `first +N` and keeps the source group', () => {
    const status = group({
      options: [
        { id: 'running', label: 'Running', checked: true, onToggle: vi.fn() },
        { id: 'done', label: 'Done', checked: true, onToggle: vi.fn() },
      ],
    });
    const [chip] = buildAppliedFilters([status]);
    expect(chip.value).toBe('Running +1');
    expect(chip.group).toBe(status);
    expect(chip).not.toHaveProperty('tooltip');
  });

  it('removes every checked option in the group', () => {
    const running = vi.fn();
    const done = vi.fn();
    const status = group({
      options: [
        { id: 'running', label: 'Running', checked: true, onToggle: running },
        { id: 'done', label: 'Done', checked: true, onToggle: done },
      ],
    });
    buildAppliedFilters([status])[0].onRemove();
    expect(running).toHaveBeenCalledOnce();
    expect(done).toHaveBeenCalledOnce();
  });

  it('counts every checked option across groups', () => {
    const status = group({
      options: [
        { id: 'running', label: 'Running', checked: true, onToggle: vi.fn() },
        { id: 'done', label: 'Done', checked: true, onToggle: vi.fn() },
      ],
    });
    expect(countAppliedFilters([status, group({ id: 'owner' })])).toBe(2);
  });
});
