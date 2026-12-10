import { cva } from 'class-variance-authority';
import { TASK_ISSUE_TYPE } from '@/constants/taskCanonical';

/**
 * Class recipes for the task issue-type visuals, keyed by canonical issue
 * type via cva variants. Tones come from the task-badges design reference's
 * dark pairs (the app is dark throughout): -900 tints with gray-100 ink for
 * the chip, solid -600 fills for the tile (gray-500 for unknown).
 */

/** Chip (soft-pill tag) fill and ink per canonical issue type. */
export const taskTypeChipVariants = cva('', {
  variants: {
    type: {
      [TASK_ISSUE_TYPE.BUG]: 'bg-red-900 text-gray-100',
      [TASK_ISSUE_TYPE.FEATURE]: 'bg-green-900 text-gray-100',
      [TASK_ISSUE_TYPE.STORY]: 'bg-blue-900 text-gray-100',
      [TASK_ISSUE_TYPE.TASK]: 'bg-gray-800 text-gray-100',
      [TASK_ISSUE_TYPE.EPIC]: 'bg-purple-900 text-gray-100',
      [TASK_ISSUE_TYPE.SUBTASK]: 'bg-teal-900 text-gray-100',
      [TASK_ISSUE_TYPE.UNKNOWN]: 'bg-gray-800 text-gray-100',
    },
  },
});

/**
 * Solid tile fill per canonical issue type. Radius is pinned to 3px — the
 * design's `rounded-sm` on its own scale; the app theme's `rounded-sm` token
 * is 6px, which would pill the tile.
 */
export const taskTypeTileVariants = cva(
  'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] text-white',
  {
    variants: {
      type: {
        [TASK_ISSUE_TYPE.BUG]: 'bg-red-600',
        [TASK_ISSUE_TYPE.FEATURE]: 'bg-green-600',
        [TASK_ISSUE_TYPE.STORY]: 'bg-blue-600',
        [TASK_ISSUE_TYPE.TASK]: 'bg-gray-600',
        [TASK_ISSUE_TYPE.EPIC]: 'bg-purple-600',
        [TASK_ISSUE_TYPE.SUBTASK]: 'bg-teal-600',
        [TASK_ISSUE_TYPE.UNKNOWN]: 'bg-gray-500',
      },
    },
  }
);
