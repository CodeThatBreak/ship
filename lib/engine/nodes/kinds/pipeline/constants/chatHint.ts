import 'server-only';

/**
 * C5: the pipeline chat guard's first-turn hint — returned when the MR
 * target cannot be resolved at all. Neutral, names the levers (a named
 * branch with an open MR, or a build that creates the MR), no sermon.
 */
export const PIPELINE_CHAT_HINT =
  'No merge request to watch yet — name a branch with an open MR, or run a build to create one first.';
