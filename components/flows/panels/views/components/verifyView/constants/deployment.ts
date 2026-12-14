/** How long the clicked-Deploy latch holds the spinner when the engine has
 *  not yet signalled provisioning (the sandbox/event polls lag the click by
 *  seconds; without the latch the Deploy button flickers back in between). */
export const DEPLOY_SUBMITTED_LATCH_MS = 10_000;

export const DEPLOY_LABEL = 'Deploy';
export const DEPLOYING_LABEL = 'Deploying…';
export const STOP_PREVIEW_LABEL = 'Stop preview';
export const STOP_PREVIEW_TITLE =
  'Preview sandbox — the verification record is unchanged. Stop it when done inspecting.';

/** Deploy hint while the node is still pending (verification has not run). */
export const DEPLOY_HINT_PENDING =
  'Preview only — brings the app up to inspect; verification still runs separately.';
/** Deploy hint once a verdict is recorded (preview never changes it). */
export const DEPLOY_HINT_RECORDED = 'Preview only — the recorded verdict stays as-is.';
