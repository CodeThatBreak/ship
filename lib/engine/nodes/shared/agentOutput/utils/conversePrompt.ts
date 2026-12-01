import "server-only";

/**
 * The read-only ask turn's prompt tail. An ask has NO output contract — it is
 * deliberately the one agent turn in the engine whose response is not
 * validated against a schema, so the wording here is the whole contract.
 *
 * It lives on its own so both the agent-run tier and the declarative agent
 * kind append byte-identical bytes, and so the "do not redo the work" clause
 * cannot drift between them.
 */
export const composeConversePrompt = (content: string): string =>
  `${content}\n\n` +
  "— Respond conversationally and concisely. This is a question about your work, " +
  "not a request to redo it: do not produce a new plan, diff, or plan-meta block, " +
  "and do not modify any files.";

/** The transcript reply when an ask turn's agent finished with no text. Never
 *  an empty assistant message (the feed would render a blank bubble). */
export const CONVERSE_EMPTY_REPLY = "Done.";
