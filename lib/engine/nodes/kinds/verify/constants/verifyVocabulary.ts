import 'server-only';

/** Durable progress artifact kind (artifact meta = VerifyProgress, the GateProgressStore precedent). */
export const VERIFY_PROGRESS_ARTIFACT = 'verify_progress';
/** The report artifact kind. */
export const VERIFY_REPORT_ARTIFACT = 'verify_report';
/** Prompt template used for fix runs (the retry loop resolves it per failed attempt). */
export const VERIFY_FIX_PROMPT_KEY = 'verify_fix';
/** Prompt template for agent-mode verification runs (the verdict source). */
export const VERIFY_AGENT_PROMPT_KEY = 'verify_agent';
/** Prompt template for fix runs that follow a failed agent-mode verdict. */
export const VERIFY_FIX_AGENT_PROMPT_KEY = 'verify_fix_agent';
/** Where the verify command's report JSON lands inside the sandbox — the
 *  `$DEVFLOW_OUTPUT` path the node reads back after the command runs. */
export const VERIFY_OUTPUT_PATH = '/tmp/devflow-verify-output.json';
