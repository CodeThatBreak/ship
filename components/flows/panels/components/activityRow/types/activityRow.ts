/**
 * The shared activity-row shapes (§2.4 — promoted from the verify panel the
 * moment a second consumer existed): one row of a run timeline, its expandable
 * body sections, and the live container-output state the streaming row renders.
 * No verify-domain vocabulary lives here — the rows are authored by the
 * feature's derivation utils, the renderer only draws them.
 */

/** One expandable body section of an activity row (a log tail, a report). */
export type TimelineBodySection = {
  /** short label above the block (e.g. "stdout") */
  title?: string;
  content: string;
  /** destructive = an error tail */
  tone?: 'default' | 'destructive';
};

export type TimelineActivityKind =
  | 'worktree'
  | 'image'
  | 'container'
  | 'command'
  | 'terminal'
  | 'health'
  | 'url'
  | 'agent'
  | 'tool'
  | 'contract'
  | 'fix'
  | 'deps'
  | 'error'
  | 'info';

/** One activity row inside a step — a fact, a command, or a completed signal. */
export type TimelineActivity = {
  id: string;
  kind: TimelineActivityKind;
  label: string;
  /** mono detail after the label (a path, a command, a clock time) */
  detail?: string | null;
  /** right-aligned meta (an exit code) */
  meta?: string | null;
  metaTone?: 'success' | 'destructive' | 'warning';
  /** the row's step is still in flight — render a spinning loader instead of the kind icon */
  spinning?: boolean;
  /** expandable body sections; null/empty = not expandable */
  body?: TimelineBodySection[];
  /** the row streams the live container output (body rendered by the panel) */
  stream?: boolean;
};

/** The live container-output state the panel polls while the run is live. */
export type LiveLogsState = {
  /** the docker logs tail; null = nothing printed (or not readable yet) */
  content: string | null;
  /** the snapshot read failed */
  failed: boolean;
  /** the sandbox row's status; null = no sandbox row exists yet (the panel
   *  polls while the node runs, but the container may not exist during the
   *  worktree phase) */
  status: string | null;
};
