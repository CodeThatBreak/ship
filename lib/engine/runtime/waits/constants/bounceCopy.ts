import "server-only";

/**
 * F4 (review-standalone-flows.md): the comment-bounce lifecycle copy — the
 * shared message both bounce call sites emit (the poller's
 * `checkDiscussions` and the ingestor's webhook path). Node-neutral: it
 * names the WAITING node key (the debounced-comments listener that holds
 * the wait — `resolve` in the SDLC chain, `review` in a standalone review
 * template), never a downstream chain stage; the old "then the pipeline
 * gate" tail is gone (a standalone flow may have no gate at all).
 */
export const bounceQueuedCopy = (
  waitingNodeKey: string,
  schedule: string,
  quietMinutes: number,
): string => `${waitingNodeKey} queued for ${schedule} (${quietMinutes} min quiet)`;
