/**
 * Pre-code fallback patterns (§ verifyRun header): rows written before the
 * event-code vocabulary carry no `code`, so the panel still parses their
 * messages. Coded rows never touch these — classification is code-first.
 * Legacy: pre-code rows only.
 */
export const SANDBOX_PROVISIONING_PATTERN = /sandbox provisioning \(image (.+?)\)/;
/** Legacy: pre-code rows only. */
export const SANDBOX_READY_PATTERN = /sandbox ready at (\S+)/;
/** Legacy: pre-code rows only. */
export const SANDBOX_READY_GENERIC_PATTERN = /sandbox ready/;
/** Legacy: pre-code rows only. */
export const ATTEMPT_EXIT_PATTERN = /verify command exited (-?\d+)/;
/** Legacy: pre-code rows only. */
export const ATTEMPT_DURATION_PATTERN = /\(([\d.]+)s\)/;
/** Legacy: pre-code rows only. */
export const ATTEMPT_TIMEOUT_PATTERN = /\(killed after timeout\)/;
/** Legacy: pre-code rows only. */
export const AGENT_RUN_PATTERN = /verification (started|finished)/;
/** Legacy: pre-code rows only. */
export const AGENT_RUN_FINISH_PATTERN = /verification finished/;
/** Legacy: pre-code rows only. */
export const FIX_MARKER_PATTERN = /fix run (\d+)/i;
/** Legacy: pre-code rows only. */
export const AGENT_RUN_LIFECYCLE_PATTERN = /started \(agent\)| finished/;
