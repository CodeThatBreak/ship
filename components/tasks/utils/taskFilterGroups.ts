import { TASK_ASSIGNEE, TASK_FILTER } from '@/constants/tasks';
import type { TableFilterGroup } from '@/components/shared/tableScreen/components/toolbar/components/filter/types/filter';
import type { TaskProviderInfo } from '@/types/tasks';
import { STATUS_VALUES } from '../constants/tasks';

type FilterValue = { value: string; label: string };

/**
 * Maps the tasks feed's filters onto the table toolbar's filter groups.
 * Assignee is single-choice (always one value); provider and status toggle
 * on and off.
 */
export function buildTaskFilterGroups({
  providers,
  filters,
  onToggle,
}: {
  providers: readonly TaskProviderInfo[];
  filters: Record<string, string>;
  onToggle: (key: string, value: string) => void;
}): TableFilterGroup[] {
  const group = (id: string, label: string, values: readonly FilterValue[]): TableFilterGroup => ({
    id,
    label,
    options: values.map(entry => ({
      id: entry.value,
      label: entry.label,
      checked: filters[id] === entry.value,
      onToggle: () => onToggle(id, entry.value),
    })),
  });

  return [
    ...(providers.length > 0
      ? [
          group(
            TASK_FILTER.PROVIDER,
            'Provider',
            providers.map(provider => ({ value: provider.kind, label: provider.label }))
          ),
        ]
      : []),
    group(TASK_FILTER.ASSIGNEE, 'Assignee', [
      { value: TASK_ASSIGNEE.ME, label: 'Me' },
      { value: TASK_ASSIGNEE.ANY, label: 'Anyone' },
    ]),
    group(TASK_FILTER.STATUS_CATEGORY, 'Status', STATUS_VALUES),
  ];
}
