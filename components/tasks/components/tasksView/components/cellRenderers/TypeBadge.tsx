'use client';
import { SoftPill } from '@/components/shared/pill/SoftPill';
import { TASK_ISSUE_TYPE_LABELS, type CanonicalTaskIssueType } from '@/constants/taskCanonical';
import { TASK_ISSUE_TYPE_TAG, badgeLabel } from '../../../../constants/tasks';
import { TypeTile } from './TypeTile';

/**
 * Issue-type tag (soft pills): -50 tint chip with the solid-tile glyph, text
 * is the provider-verbatim label (canonical label fallback), tooltip names
 * the canonical type.
 */
export const TypeBadge = ({
  issueType,
  canonicalIssueType,
  filled = true,
}: {
  issueType: string;
  canonicalIssueType: CanonicalTaskIssueType;
  /** `false` drops the tag fill — tile and label only */
  filled?: boolean;
}) => {
  const { chipClassName, tileClassName, Icon } = TASK_ISSUE_TYPE_TAG[canonicalIssueType];
  const label = badgeLabel(issueType, TASK_ISSUE_TYPE_LABELS[canonicalIssueType]);
  return (
    <SoftPill
      variant="tinted"
      filled={filled}
      shape="tag"
      className={chipClassName}
      title={TASK_ISSUE_TYPE_LABELS[canonicalIssueType]}
      leading={<TypeTile tileClassName={tileClassName} tileIcon={Icon} />}
    >
      {label}
    </SoftPill>
  );
};
