/** The flows table's switchable views (Running / Finished used to be two sections). */
export const FLOW_VIEW = {
  ALL: 'all',
  RUNNING: 'running',
  FINISHED: 'finished',
} as const;

export type FlowView = (typeof FLOW_VIEW)[keyof typeof FLOW_VIEW];

export function isFlowView(value: string): value is FlowView {
  return (Object.values(FLOW_VIEW) as string[]).includes(value);
}
