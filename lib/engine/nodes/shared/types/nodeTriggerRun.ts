import 'server-only';

/** One run inside an engine-triggered bundle. Input is parseInput-validated by the engine. */
export interface NodeTriggerRun {
  input: unknown;
}
