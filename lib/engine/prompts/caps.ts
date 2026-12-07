import 'server-only';

/** The task-description cap inside the fenced task-context block (review / plan / build prompt paths). */
export const TASK_CONTEXT_CAP = 4000;

/** The MR diff cap the review prompt assembles (engine-side; the GitLab-side
 *  change-set truncation is separate and stays noted by the host payload). */
export const REVIEW_DIFF_CAP = 60_000;
