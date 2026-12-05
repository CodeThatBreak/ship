import "server-only";

/**
 * B2 (review-standalone-flows.md): the review chat guard's first-turn hint —
 * returned when the MR target cannot be resolved at all. Neutral, names the
 * levers (the review panel's branch input, or a build that creates the MR),
 * no sermon — the "Run AI review"-labeled send button stops answering a 500.
 */
export const REVIEW_CHAT_HINT =
  "No merge request to review yet — name a branch with an open MR (the review panel's branch input), or run a build to create one first.";
