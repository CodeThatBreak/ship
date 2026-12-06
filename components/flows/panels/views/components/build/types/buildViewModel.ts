import type { Artifact } from '@/types/flow';

/** Derived facts shared by the build footer and code-diff tab. */
export interface BuildViewModel {
  latest: Artifact | undefined;
  canApprove: boolean;
  /** the MR-creation busy state: post-acceptance (`approved`) or the
   *  approval-off automatic path (`done` with no MR yet) */
  creatingMr: boolean;
  /** the node failed — the failure notice owns the retry, no approval prompt */
  failed: boolean;
  /** pending and never-run (no output, no diff artifact): the footer offers
   *  the Start build affordance and the levers empty state (G2) */
  canStartBuild: boolean;
  mrError: string | null;
  approve: () => void;
}
