export const START_CONTRACT_EDITOR_UI = {
  RUN_CONTEXT_ID: 'node-run-context',
  RUN_CONTEXT_ROWS: 8,
  RUN_CONTEXT_PLACEHOLDER: `{
  task: string
  priority?: number
  labels: string[]
  settings: Record<string, unknown>
}`,
  LABEL_PLACEHOLDER: 'Label shown in forms (optional)',
  DEFAULT_PLACEHOLDER: 'Default value (optional)',
} as const;
