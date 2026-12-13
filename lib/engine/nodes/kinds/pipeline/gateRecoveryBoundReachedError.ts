import 'server-only';

/**
 * Thrown when a bounded drive (recovery, T16) exhausts its poll budget
 * without reaching a terminal — `PipelineNode.recover()` maps it to
 * `{ kind: "manual" }` instead of blocking the reconciler pass.
 */
export class GateRecoveryBoundReachedError extends Error {
  constructor() {
    super('gate recovery poll budget exhausted before a terminal outcome');
    this.name = 'GateRecoveryBoundReachedError';
  }
}
