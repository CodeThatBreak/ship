/** GitLab MR label names used for telemetry and settings defaults. */
export const GITLAB_MR_LABEL = {
  DEVFLOW: 'devflow',
} as const;

/**
 * Labels always applied when DevFlow creates a merge request (telemetry).
 * Merged first; instance and node labels append after, deduped.
 */
export const GITLAB_TELEMETRY_MR_LABELS = [GITLAB_MR_LABEL.DEVFLOW] as const;

/** Pre-filled on new GitLab instances in settings (matches telemetry labels). */
export const GITLAB_INSTANCE_DEFAULT_MR_LABELS = GITLAB_TELEMETRY_MR_LABELS;

/** Comma-separated form for settings connect/edit fields. */
export const GITLAB_INSTANCE_DEFAULT_MR_LABELS_TEXT = GITLAB_INSTANCE_DEFAULT_MR_LABELS.join(', ');

/** Merge telemetry, instance defaults, and per-request labels (order-stable, deduped). */
export const mergeGitlabMrLabels = (
  instanceLabels: readonly string[],
  requestLabels?: readonly string[]
): string[] => [...new Set([...GITLAB_TELEMETRY_MR_LABELS, ...instanceLabels, ...(requestLabels ?? [])])];