/**
 * The verify panel's timeline shapes (the ActivitySteps design): one step per
 * engine phase, each with collapsible activity rows — everything the panel
 * shows about a run in one place. Derived in `utils/verifyTimeline.ts`.
 */
import type { RunStepStatus } from './verifyRun';
import type { VerifyStepId } from '../constants/verify';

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
  /** expandable body sections; null/empty = not expandable */
  body?: TimelineBodySection[];
  /** the row streams the live container output (body rendered by the panel) */
  stream?: boolean;
};

/** One timeline step — a stage of the verify run with its activities. */
export type TimelineStep = {
  id: VerifyStepId;
  title: string;
  status: RunStepStatus;
  /** the completed stage's measured duration (null when not measurable) */
  durationMs?: number | null;
  /** while active, the iso timestamp the elapsed clock ticks against */
  liveDurationSince?: string | null;
  activities: TimelineActivity[];
};

/** The live container-output state the panel polls while the run is live. */
export type LiveLogsState = {
  /** the docker logs tail; null = nothing printed (or not readable yet) */
  content: string | null;
  /** the snapshot read failed */
  failed: boolean;
};
