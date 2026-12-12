import 'server-only';

/**
 * MR label vocabulary: where merge-request labels are configured (see the
 * git-host port's `CreateChangeRequestInput.labels`). The build node's
 * config knob — comma-separated in the form UI, an array in raw template
 * config — rides the `mr_create` job payload and the declarative verb's
 * config read.
 */
export const MR_LABELS = {
  /** the node-config key (build node configSchema + template editor field) */
  CONFIG_KEY: 'mr_labels',
} as const;
