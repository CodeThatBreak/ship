import { resolveCanonical } from '@/modules/taskMapping/utils';
import type { TaskFieldKind, TaskMappingRule } from '@/modules/taskMapping/types';
import { TASK_STATUS } from '@/constants/taskCanonical';

/** Rules targeting the `unknown` sentinel (identical literal across kinds). */
const UNKNOWN_TARGET = TASK_STATUS.UNKNOWN;

/**
 * Index of the first rule that decides this label's resolution under
 * first-match-wins, or -1 when no rule matches. Derived with the shared
 * resolver itself (prefix slices — rule i matches iff the prefix ending at i
 * already resolves to its target), so the preview's "which rule matched"
 * can never drift from the value the server computes for the same rules.
 *
 * Rules targeting `unknown` are skipped: their outcome is indistinguishable
 * from no match at all (the resolver's fallback), so reporting them would
 * claim a match for every unmatched label.
 */
export const findMatchingRuleIndex = (
  kind: TaskFieldKind,
  rules: readonly TaskMappingRule[],
  label: string | null | undefined,
): number => {
  for (let index = 0; index < rules.length; index += 1) {
    if (rules[index].target === UNKNOWN_TARGET) continue;
    if (resolveCanonical(kind, rules.slice(0, index + 1), label) === rules[index].target) {
      return index;
    }
  }
  return -1;
};
