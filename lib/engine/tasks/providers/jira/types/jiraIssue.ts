import 'server-only';

import type { CanonicalTaskIssueType, CanonicalTaskPriority, CanonicalTaskStatus } from '@/constants/taskCanonical';

export interface JiraIssue {
  id: string;
  key: string;
  summary: string;
  description: string;
  /** provider-verbatim status label */
  status: string;
  /** provider-verbatim issue-type label */
  issueType: string;
  /** provider-verbatim priority label */
  priority: string;
  /** canonical classification, mapped from the verbatim labels at normalize time */
  canonicalStatus: CanonicalTaskStatus;
  canonicalPriority: CanonicalTaskPriority;
  canonicalIssueType: CanonicalTaskIssueType;
  externalUrl: string;
  /** Parent issue key when this is a sub-task (e.g. a story's child). */
  parentKey: string;
  raw: unknown;
}
