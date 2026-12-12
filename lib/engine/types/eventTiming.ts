import 'server-only';

/**
 * EventTiming — the engine-wide timing contract for event `data` (engine/types/
 * — the engine's shared type vocabulary). Every timing-bearing event carries
 * the SAME three fields so feed consumers and any future reader derive
 * durations uniformly instead of re-parsing prose.
 *
 * The contract: an event that TERMINATES a measured phase carries the phase's
 * `startedAt` (ISO 8601) and `finishedAt` (ISO 8601) plus `durationMs`
 * (finishedAt − startedAt). `null` means "not known" — legacy rows predating
 * the timing stamps or an unparseable clock value — and consumers must treat
 * `null` as unknown, never as zero.
 */
export interface EventTiming {
  startedAt: string | null;
  finishedAt: string;
  durationMs: number | null;
}
