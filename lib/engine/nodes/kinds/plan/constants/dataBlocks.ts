import 'server-only';

/**
 * Stable, template-scoped ids of the plan kind's excludable run-data blocks
 * (run-data-selection.md §3.1/§3.3). The kind's prompt template marks each
 * data block with its id and the kind's `configSchema` `excluded_data_blocks`
 * enum both import this one file, so the two sides cannot drift. Ids are
 * sticky once stored configs reference them — same constraint as schema
 * enum values; removing one is a compat break.
 */
export const PLAN_DATA_BLOCK_IDS = ['planContext'] as const;

export type PlanDataBlockId = (typeof PLAN_DATA_BLOCK_IDS)[number];
