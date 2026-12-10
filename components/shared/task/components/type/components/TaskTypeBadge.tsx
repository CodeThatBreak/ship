'use client';
import { SoftPill } from '@/components/shared/pill/SoftPill';
import { badgeLabel } from '@/components/shared/pill/badgeLabel';
import { TASK_ISSUE_TYPE_LABELS, type CanonicalTaskIssueType } from '@/constants/taskCanonical';
import { TaskTypeTile } from './TaskTypeTile';
import { taskTypeChipVariants } from '../constants/taskTypeVariants';

/**
 * Issue-type tag (soft pills): -900 tint chip with the solid-tile glyph, text
 * is the provider-verbatim label (canonical label fallback), tooltip names
 * the canonical type.
 */
export const TaskTypeBadge = ({
  issueType,
  canonicalIssueType,
  filled = true,
}: {
  issueType: string;
  canonicalIssueType: CanonicalTaskIssueType;
  /** `false` drops the tag fill — tile and label only */
  filled?: boolean;
}) => {
  const label = badgeLabel(issueType, TASK_ISSUE_TYPE_LABELS[canonicalIssueType]);
  return (
    <SoftPill
      variant="tinted"
      filled={filled}
      shape="tag"
      className={taskTypeChipVariants({ type: canonicalIssueType })}
      title={TASK_ISSUE_TYPE_LABELS[canonicalIssueType]}
      leading={<TaskTypeTile type={canonicalIssueType} />}
    >
      {label}
    </SoftPill>
  );
};