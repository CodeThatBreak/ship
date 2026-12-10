/** The flows table's group-by levels, outermost first in the picker. */
export const FLOW_GROUP_BY = {
  TICKET: 'ticket',
  TEMPLATE: 'template',
} as const;

export type FlowGroupBy = (typeof FLOW_GROUP_BY)[keyof typeof FLOW_GROUP_BY];

export function isFlowGroupBy(value: string): value is FlowGroupBy {
  return (Object.values(FLOW_GROUP_BY) as string[]).includes(value);
}

/** Picker labels per group-by level. */
export const FLOW_GROUP_BY_LABEL: Readonly<Record<FlowGroupBy, string>> = {
  [FLOW_GROUP_BY.TICKET]: 'Ticket',
  [FLOW_GROUP_BY.TEMPLATE]: 'Template',
};
