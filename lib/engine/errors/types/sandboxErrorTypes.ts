import 'server-only';

/** Why a sandbox operation failed — the caller maps these to node outcomes and events. */
export type SandboxErrorCode =
  | 'unavailable' // docker CLI missing / daemon down
  | 'quota' // MAX_CONCURRENT_SANDBOXES reached
  | 'create_failed'
  | 'health_timeout' // app never became healthy
  | 'restart_failed' // docker restart exited non-zero — the container was NOT restarted
  | 'output_too_large' // docker CLI output exceeded SANDBOX_DOCKER_OUTPUT_MAX_BYTES
  | 'not_found'; // no sandbox for this node
