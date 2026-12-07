/** Settings → Integrations primary views. */
export const INTEGRATIONS_TAB = {
  GIT: 'git',
  TASK: 'task',
  HARNESS: 'harness',
} as const;

export type IntegrationsTab = (typeof INTEGRATIONS_TAB)[keyof typeof INTEGRATIONS_TAB];
