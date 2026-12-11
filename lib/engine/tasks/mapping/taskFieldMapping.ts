import 'server-only';

import { JIRA_DEFAULT_FIELD_MAPPINGS } from './constants/jiraDefaultRules';
import {
  TASK_ISSUE_TYPE,
  TASK_PRIORITY,
  TASK_STATUS,
  type CanonicalTaskIssueType,
  type CanonicalTaskPriority,
  type CanonicalTaskStatus,
} from '@/constants/taskCanonical';
import type { TaskFieldKind, TaskFieldMappingConfig, TaskMappingRule } from '@/modules/taskMapping/types';
import {
  isCanonicalTaskIssueType,
  isCanonicalTaskPriority,
  isCanonicalTaskStatus,
  resolveCanonical,
} from '@/modules/taskMapping/utils';

/**
 * Maps provider-verbatim task labels to canonical values
 * (`docs/canonical-task-fields-plan.md`).
 *
 * Resolution chain per label: caller-supplied instance rules → the Jira
 * default rules → `'unknown'`. First match wins across the whole chain —
 * instance rules are consulted first, and any match there wins over defaults.
 *
 * Wiring note for PR 2 (per-instance rules from `jira_instances.field_mappings`):
 * the constructor is intentionally dependency-free and every method takes an
 * optional `rules` argument, so the provider (which already holds the instance
 * row on every fetch) can pass the parsed `TaskFieldMappingConfig` straight
 * through — no async loader or injected DB handle needs to reshape this API.
 * If a later PR prefers a `rulesFor(instanceId)` injection instead, it can be
 * added as an optional constructor argument without touching these signatures.
 */
export class TaskFieldMapping {
  /** Canonical status for a verbatim provider label. */
  canonicalStatus(label: string | null | undefined, rules?: TaskFieldMappingConfig): CanonicalTaskStatus {
    const resolved = this.resolve('status', label, rules?.status);
    return isCanonicalTaskStatus(resolved) ? resolved : TASK_STATUS.UNKNOWN;
  }

  /** Canonical priority for a verbatim provider label. */
  canonicalPriority(label: string | null | undefined, rules?: TaskFieldMappingConfig): CanonicalTaskPriority {
    const resolved = this.resolve('priority', label, rules?.priority);
    return isCanonicalTaskPriority(resolved) ? resolved : TASK_PRIORITY.UNKNOWN;
  }

  /** Canonical issue type for a verbatim provider label. */
  canonicalIssueType(label: string | null | undefined, rules?: TaskFieldMappingConfig): CanonicalTaskIssueType {
    const resolved = this.resolve('issueType', label, rules?.issueType);
    return isCanonicalTaskIssueType(resolved) ? resolved : TASK_ISSUE_TYPE.UNKNOWN;
  }

  /** Instance rules first, then the provider defaults — first match wins. */
  private resolve(kind: TaskFieldKind, label: string | null | undefined, instanceRules?: TaskMappingRule[]): string {
    const merged = [...(instanceRules ?? []), ...JIRA_DEFAULT_FIELD_MAPPINGS[kind]];
    return resolveCanonical(kind, merged, label);
  }
}
