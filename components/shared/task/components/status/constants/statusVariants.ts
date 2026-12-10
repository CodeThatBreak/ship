import { cva } from 'class-variance-authority';
import { TASK_STATUS } from '@/constants/taskCanonical';

/**
 * Status pill tone per canonical status, from the task-badges design
 * reference's dark pairs: -900 tints with -200 ink (gray-800 with gray-300
 * for todo/cancelled). Unknown also switches the pill to the dashed SoftPill
 * variant; its dashed-border class is carried here.
 */
export const statusPillVariants = cva('', {
  variants: {
    status: {
      [TASK_STATUS.TODO]: 'bg-gray-800 text-gray-300',
      [TASK_STATUS.IN_PROGRESS]: 'bg-blue-900 text-blue-200',
      [TASK_STATUS.IN_REVIEW]: 'bg-purple-900 text-purple-200',
      [TASK_STATUS.BLOCKED]: 'bg-red-900 text-red-200',
      [TASK_STATUS.DONE]: 'bg-green-900 text-green-200',
      [TASK_STATUS.CANCELLED]: 'bg-gray-800 text-gray-300',
      [TASK_STATUS.UNKNOWN]: 'border-gray-500 text-gray-300',
    },
  },
});
