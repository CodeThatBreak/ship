import type { Draft } from '@/components/templateEditor/draft';
import type { TaskProviderInfo } from '@/components/templateEditor/types';

/**
 * The {{task.*}} chip vocabulary: the template's declared task type picks the
 * provider whose contextFields every node configurator offers.
 */
export function resolveTaskFields(draft: Draft, providers: TaskProviderInfo[]): TaskProviderInfo['contextFields'] {
  const taskType = String(draft.template.trigger?.task_type ?? providers[0]?.kind ?? '');
  const taskProvider = providers.find(p => p.kind === taskType) ?? providers[0] ?? null;
  return taskProvider?.contextFields ?? [];
}
