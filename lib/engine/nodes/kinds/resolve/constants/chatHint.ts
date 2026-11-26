import "server-only";

/**
 * C-R2: the resolve chat guard's first-turn hint — returned when the MR
 * target cannot be resolved at all. Neutral, names the levers (the panel's
 * branch input, or a build that creates the MR), no sermon.
 */
export const RESOLVE_CHAT_HINT =
  "No merge request to resolve yet — name a branch with an open MR (the resolve panel's branch input), or run a build to create one first.";
