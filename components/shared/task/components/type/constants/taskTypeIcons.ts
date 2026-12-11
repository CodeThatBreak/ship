import {
  Bookmark,
  Bug,
  Check,
  CircleHelp,
  DiagramFlowVertical,
  Plus,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { TASK_ISSUE_TYPE, type CanonicalTaskIssueType } from '@/constants/taskCanonical';

/** Lucide glyph per canonical issue type, rendered white on the type tile. */
export const TASK_TYPE_ICONS: Record<CanonicalTaskIssueType, LucideIcon> = {
  [TASK_ISSUE_TYPE.BUG]: Bug,
  [TASK_ISSUE_TYPE.FEATURE]: Plus,
  [TASK_ISSUE_TYPE.STORY]: Bookmark,
  [TASK_ISSUE_TYPE.TASK]: Check,
  [TASK_ISSUE_TYPE.EPIC]: Zap,
  [TASK_ISSUE_TYPE.SUBTASK]: DiagramFlowVertical,
  [TASK_ISSUE_TYPE.UNKNOWN]: CircleHelp,
};
