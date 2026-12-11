/**
 * Parse a comma-separated label input (the connect form's shape) into the
 * cleaned list the API expects: trimmed, empties dropped, deduped.
 */
export const parseLabels = (raw: string | undefined): string[] => [
  ...new Set((raw ?? '').split(',').map(label => label.trim()).filter(Boolean)),
];
