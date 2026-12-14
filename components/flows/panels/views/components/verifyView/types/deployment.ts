/** The deployment card's shapes (client-safe). */

/** The sandbox-snapshot fields the deployment card reads (a structural subset
 *  of the client's `SandboxSnapshot` mirror — the util never imports the
 *  hook module). All null with no sandbox row. */
export type SandboxDeploymentSource = {
  status: string | null;
  baseUrl: string | null;
  containerName: string | null;
  provisionStartedAt: string | null;
  phase: string | null;
  error?: string | null;
  spec: {
    image: string | null;
    containerPort: number | null;
    cpus: number | null;
    memoryMb: number | null;
  } | null;
};

/** The deployment card's facts: the allocated sandbox (image, container,
 *  URL, CPU/memory limits, ports, start command) resolved snapshot-first,
 *  then the run's lifecycle facts, then the node's configured defaults —
 *  the card renders before deploy (configured facts) and after teardown
 *  (historical facts) from this one shape. */
export type DeploymentFacts = {
  /** a sandbox row exists (or provisioning was observed) */
  deployed: boolean;
  /** the container can be reached at `url` right now */
  urlLive: boolean;
  url: string | null;
  image: string | null;
  container: string | null;
  /** the port the app listens on inside the container */
  containerPort: number | null;
  /** allocated CPU limit (the row's spec, else the engine default) */
  cpus: number;
  /** allocated memory limit in MB (the row's spec, else the engine default) */
  memoryMb: number;
  runCommand: string | null;
  /** the provisioning step running right now (null once live/terminal) */
  phase: string | null;
  /** when provisioning began (iso) — null before deploy */
  startedAt: string | null;
  /** the failed sandbox row's provisioning error — null unless failed */
  error: string | null;
};

/** The card's manual-deploy affordance: a preview Deploy whenever no run
 *  owns the sandbox. Null hides the header button (a live preview shows Stop
 *  instead; while deploying it collapses to a spinner). */
export type DeployAction = { label: string; hint: string };
