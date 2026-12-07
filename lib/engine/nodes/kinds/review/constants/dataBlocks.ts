import 'server-only';

/**
 * Stable, template-scoped ids of the review kind's excludable run-data
 * blocks (run-data-selection.md §3.1/§3.3). The kind's prompt template marks
 * each data block with its id and the kind's `configSchema`
 * `excluded_data_blocks` enum both import this one file, so the two sides
 * cannot drift. Ids are sticky once stored configs reference them — same
 * constraint as schema enum values; removing one is a compat break.
 */
export const REVIEW_DATA_BLOCK_IDS = ['taskContext', 'diff'] as const;

export type ReviewDataBlockId = (typeof REVIEW_DATA_BLOCK_IDS)[number];
