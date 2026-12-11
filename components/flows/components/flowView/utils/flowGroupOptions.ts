import type { TableScreenGroupOption } from '@/components/shared/tableScreen/types';
import type { FlowSummary } from '@/types/flows';
import { FLOW_GROUP_BY, FLOW_GROUP_BY_LABEL } from '../constants/groupBy';

const NO_TEMPLATE_LABEL = 'No template';

/** Distinct values in first-seen order (the known universe for empty groups). */
function distinct<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

/**
 * The flows table's groupable fields: ticket (`taskKey`, labelled with the
 * ticket's summary) and template (`templateName`, absent templates bucketed
 * under "No template"). `allKeys` derives from the full flow list so
 * "Show empty groups" can render tickets/templates with no rows in the
 * current view. Rebuilt when the flow list changes; the screen owns only
 * the selection and collapsed state (`useFlowViewState`).
 */
export function flowGroupOptions(flows: readonly FlowSummary[]): readonly TableScreenGroupOption<FlowSummary>[] {
  const allTaskKeys = distinct(flows.map(flow => flow.taskKey));
  const allTemplateNames = distinct(flows.map(flow => flow.templateName ?? null));

  return [
    {
      id: FLOW_GROUP_BY.TICKET,
      label: FLOW_GROUP_BY_LABEL[FLOW_GROUP_BY.TICKET],
      getKey: flow => flow.taskKey,
      getLabel: (key, bucketRows) => {
        const first = bucketRows[0];
        if (!first) return key;
        if (!first.taskSummary) return key;
        return `${key} — ${first.taskSummary}`;
      },
      getAllKeys: () => allTaskKeys,
    },
    {
      id: FLOW_GROUP_BY.TEMPLATE,
      label: FLOW_GROUP_BY_LABEL[FLOW_GROUP_BY.TEMPLATE],
      getKey: flow => flow.templateName ?? null,
      emptyLabel: NO_TEMPLATE_LABEL,
      getAllKeys: () => allTemplateNames,
    },
  ];
}
