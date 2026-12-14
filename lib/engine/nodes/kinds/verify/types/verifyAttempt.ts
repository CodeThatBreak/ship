import 'server-only';

/** One verification attempt, mode-neutral — what the bounded loop consumes
 *  regardless of how the verdict was reached. */
export interface VerifyAttempt {
  passed: boolean;
  report: Record<string, unknown>;
  /** the human-readable failure diagnostic (the exhaustion reply's tail) */
  diagnostic: string;
  /** the report artifact's content (command: the report JSON; agent: the verdict JSON) */
  artifactContent: string;
  /** the report artifact's meta (command: { exitCode }; agent: { mode, summary }) */
  artifactMeta: Record<string, unknown>;
  /** the success reply (command: the JSON fence; agent: summary + findings markdown) */
  reply: string;
  /** the fix run's failure context (command: the report — identical to today's
   *  fix-call arg; agent: the FULL verdict object, so the findings reach the
   *  fix prompt's {{sb.report}}) */
  fixContext: Record<string, unknown>;
}
