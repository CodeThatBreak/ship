import 'server-only';

/** Durable progress artifact kind (artifact meta = VerifyProgress, the GateProgressStore precedent). */
export const VERIFY_PROGRESS_ARTIFACT = 'verify_progress';
/** The report artifact kind. */
export const VERIFY_REPORT_ARTIFACT = 'verify_report';
/** Where the verify command's report JSON lands inside the sandbox — the
 *  `$DEVFLOW_OUTPUT` path the node reads back after the command runs. */
export const VERIFY_OUTPUT_PATH = '/tmp/devflow-verify-output.json';
