import type { Artifact } from "@/types/flow";

/** Derived facts shared by the build footer and code-diff tab. */
export interface BuildViewModel {
  latest: Artifact | undefined;
  canApprove: boolean;
  creatingMr: boolean;
  mrError: string | null;
  approve: () => void;
}
