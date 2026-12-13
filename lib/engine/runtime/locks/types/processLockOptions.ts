import 'server-only';

/** Hooks the lock owner wires in (worker: stop the poller on loss). */
export interface ProcessLockOptions {
  /** Called exactly once when a held lock's connection dies or the lock is gone. Never called for an intentional ProcessLock.release. */
  onLost?: (error: unknown) => void;
}
