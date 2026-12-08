import 'server-only';

/**
 * The orchestrator surface {@link FlowFinishService} drives — the engine's
 * lifecycle announcement door (`FlowEngine.emitLifecycle` delegates to the
 * `TransitionEvents`). A deliberate narrow boundary, not a public API;
 * `FlowEngine` implements it, mirroring {@link ../cancelHost.ts | CancelHost}.
 */
export interface FinishHost {
  emitLifecycle(
    flowId: string,
    nodeKey: string | null,
    message: string,
    data?: Record<string, unknown>
  ): Promise<void>;
}
