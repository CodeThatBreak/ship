import { TASK_BUCKETS } from '@/constants/taskCanonical';

/** Debounce applied to the table's free-text filter before it refetches. */
export const TEXT_DEBOUNCE_MS = 400;

/**
 * Predefined status buckets for the filter bar — derived from the canonical
 * bucket projection (`constants/taskCanonical.ts`) so the filter options and
 * the JQL translation share one source of truth.
 */
export const STATUS_VALUES: { value: string; label: string }[] = Object.values(TASK_BUCKETS).map(value => ({
  value,
  label: value,
}));
