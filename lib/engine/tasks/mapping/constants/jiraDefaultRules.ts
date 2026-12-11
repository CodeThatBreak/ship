import 'server-only';

import { TASK_ISSUE_TYPE, TASK_PRIORITY, TASK_STATUS } from '@/constants/taskCanonical';

import type { TaskFieldMappingConfig } from '@/modules/taskMapping/types';

/**
 * Built-in Jira default mapping rules — ordered rule data with
 * first-match-wins, case-insensitive substring semantics
 * (`docs/canonical-task-fields-plan.md`). Consulted only after the instance's
 * own rules fail to match, so user rules always override these.
 */

/**
 * Status rules — transcribed from `components/tasks/constants/tasks.ts`
 * (`STATUS_TONE_RULES`), with two deliberate deviations:
 *   - `wait|pending|hold|stale` maps to `blocked` rather than a warning tone:
 *     judgment call — waiting/on-hold means not actively progressing, and the
 *     canonical vocabulary has no "waiting" value. Revisit if the vocabulary
 *     grows one.
 *   - `todo|to do|backlog|open|new` → `todo` is a sanctioned addition matching
 *     the plan's outline To-Do state (the tone table had no equivalent).
 */
const JIRA_DEFAULT_STATUS_RULES = [
  { pattern: 'done|closed|resolved|complete|merged', target: TASK_STATUS.DONE },
  { pattern: 'review', target: TASK_STATUS.IN_REVIEW },
  { pattern: 'progress|testing|in dev', target: TASK_STATUS.IN_PROGRESS },
  { pattern: 'block|fail|error', target: TASK_STATUS.BLOCKED },
  { pattern: 'wait|pending|hold|stale', target: TASK_STATUS.BLOCKED },
  { pattern: 'todo|to do|backlog|open|new', target: TASK_STATUS.TODO },
];

/**
 * Priority rules — transcribed from `components/tasks/constants/tasks.ts`
 * (`PRIORITY_STYLES`, split into ranked buckets). Ordering matters under
 * substring matching: `highest` must precede `high`, and `lowest` must
 * precede `low`, or the shorter pattern swallows the longer label
 * ("lowest" contains "low").
 */
const JIRA_DEFAULT_PRIORITY_RULES = [
  { pattern: 'highest|critical|urgent', target: TASK_PRIORITY.HIGHEST },
  { pattern: 'high', target: TASK_PRIORITY.HIGH },
  { pattern: 'medium|moderate', target: TASK_PRIORITY.MEDIUM },
  { pattern: 'lowest', target: TASK_PRIORITY.LOWEST },
  { pattern: 'low', target: TASK_PRIORITY.LOW },
];

/**
 * Issue-type rules — transcribed from `components/tasks/constants/tasks.ts`
 * (`ISSUE_TYPE_STYLES`) and `lib/engine/nodes/shared/branchNamer/branchNamer.ts`.
 * The `sub-task|subtask` rule MUST precede the bare `task` rule ("sub-task"
 * contains "task", so the bare rule would swallow it).
 */
const JIRA_DEFAULT_ISSUE_TYPE_RULES = [
  { pattern: 'sub-task|subtask', target: TASK_ISSUE_TYPE.SUBTASK },
  { pattern: 'bug', target: TASK_ISSUE_TYPE.BUG },
  { pattern: 'story', target: TASK_ISSUE_TYPE.STORY },
  { pattern: 'epic', target: TASK_ISSUE_TYPE.EPIC },
  { pattern: 'feature', target: TASK_ISSUE_TYPE.FEATURE },
  { pattern: 'task', target: TASK_ISSUE_TYPE.TASK },
];

/** The default mapping chain's second layer: Jira defaults before `unknown`. */
export const JIRA_DEFAULT_FIELD_MAPPINGS = {
  status: JIRA_DEFAULT_STATUS_RULES,
  priority: JIRA_DEFAULT_PRIORITY_RULES,
  issueType: JIRA_DEFAULT_ISSUE_TYPE_RULES,
} satisfies TaskFieldMappingConfig;
