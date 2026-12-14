import 'server-only';

/**
 * The conditional pending fence's read (T07): true when the flow holds a
 * startable `pending` node (trigger auto, or debounced-comments) whose join
 * is already satisfied — work the engine can start right now, stranded by a
 * lost advance/start. Injected from composition (the engine's staging
 * cluster owns join evaluation); absent ⇒ the status fence alone decides
 * (bare-authority unit constructions keep the pre-T07 behavior).
 */
export interface StartablePendingCheck {
  hasStartablePendingNode(flowId: string): Promise<boolean>;
}
