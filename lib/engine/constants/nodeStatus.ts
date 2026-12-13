import 'server-only';

import { NODE_STATUSES, upperKeyedStatus } from '../../db/constants/rowStatuses';

/**
 * Node statuses on the engine wire — DERIVED from `NODE_STATUSES`
 * (`lib/db/constants/rowStatuses.ts`, the single source of truth mirroring
 * the PG `node_status` enum; T36). The predicate sets over this vocabulary
 * live in `runtime/transitions/constants/statusSets.ts` (step 02).
 *
 * The client mirror is `FLOW_STATUS` in `constants/flow.ts` — it cannot
 * import `lib/` (server-only), so `tests/architecture/vocabularyCoverage.test.ts`
 * enforces that its node/branch/flow subsets equal these row sets.
 */
export const NODE_STATUS = upperKeyedStatus(NODE_STATUSES);

export type EngineNodeStatus = (typeof NODE_STATUS)[keyof typeof NODE_STATUS];
