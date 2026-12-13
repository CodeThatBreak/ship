/**
 * The verify panel's timeline shapes (the ActivitySteps design): one step per
 * engine phase, each with collapsible activity rows — everything the panel
 * shows about a run in one place. Derived in `utils/verifyTimeline.ts`; the
 * row/section shapes are the shared activity-row vocabulary (§2.4).
 */
import type { RunStepStatus } from './verifyRun';
import type { VerifyStepId } from '../constants/verify';
import type { TimelineActivity } from '@/components/flows/panels/components/activityRow/types/activityRow';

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
