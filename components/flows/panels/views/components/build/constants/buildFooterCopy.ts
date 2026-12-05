/** The build footer's copy (§2.7) — one named line per derived footer state,
 *  so the branches in `BuildView` carry no strings. */
export const BUILD_FOOTER_COPY = {
  approve: "Review the diff, then create the merge request.",
  creatingMr: "Creating the merge request — the pipeline stage starts once the MR exists.",
  failed: "The build failed — retry from the failure notice above.",
  mrCreated: "Merge request created.",
  /** a run is plausibly coming (e.g. the plan → build edge may still fire) */
  diffPending: "The diff appears here once the build finishes.",
  /** pending, never-run: the empty state names the levers (G2) */
  pendingEmpty: "No build yet — approve a plan in the Plan panel, or start one here with a plan.",
  startBuild: "Start build",
} as const;
