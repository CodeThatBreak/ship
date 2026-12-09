import { describe, expect, it } from 'vitest';
import { buildAppliedFilters, countAppliedFilters } from '@/components/shared/tableScreen/components/toolbar/components/filter/utils/filter';
import type { TableFilterGroup } from '@/components/shared/tableScreen/components/toolbar/components/filter/types/filter';

const group = (overrides: Partial<TableFilterGroup> = {}): TableFilterGroup => ({
  id: 'status',
  label: 'Status',
  options: [
    { id: 'running', label: 'Running', checked: false },
    { id: 'done', label: 'Done', checked: false },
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
        { id: 'running', label: 'Running', checked: true },
        { id: 'done', label: 'Done', checked: true },
      ],
    });
    const [chip] = buildAppliedFilters([status]);
    expect(chip.value).toBe('Running +1');
    expect(chip.group).toBe(status);
    expect(chip).not.toHaveProperty('tooltip');
  });

  it('exposes every checked option so removing the chip toggles them all off', () => {
    const status = group({
      options: [
        { id: 'running', label: 'Running', checked: true },
        { id: 'done', label: 'Done', checked: true },
      ],
    });
    expect(buildAppliedFilters([status])[0].checkedOptions.map(option => option.id)).toEqual(['running', 'done']);
  });

  it('counts every checked option across groups', () => {
    const status = group({
      options: [
        { id: 'running', label: 'Running', checked: true },
        { id: 'done', label: 'Done', checked: true },
      ],
    });
    expect(countAppliedFilters([status, group({ id: 'owner' })])).toBe(2);
  });
});
