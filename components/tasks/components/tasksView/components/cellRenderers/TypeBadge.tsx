'use client';
import { SoftPill } from '@/components/shared/pill/SoftPill';
import { TASK_ISSUE_TYPE_LABELS, type CanonicalTaskIssueType } from '@/constants/taskCanonical';
import { TASK_ISSUE_TYPE_TAG, badgeLabel } from '../../../../constants/tasks';
import { TypeTile } from './TypeTile';

/**
 * Issue-type tag (soft pills): tinted chip with a solid-tone tile, text is
 * the provider-verbatim label (canonical label fallback), tooltip names the
 * canonical type.
 */
export const TypeBadge = ({
  issueType,
  canonicalIssueType,
}: {
  issueType: string;
  canonicalIssueType: CanonicalTaskIssueType;
}) => {
  const { chipClassName, tileClassName, TileIcon } = TASK_ISSUE_TYPE_TAG[canonicalIssueType];
  const label = badgeLabel(issueType, TASK_ISSUE_TYPE_LABELS[canonicalIssueType]);
  return (
    <SoftPill
      variant="tinted"
      className={chipClassName}
      title={TASK_ISSUE_TYPE_LABELS[canonicalIssueType]}
      leading={<TypeTile tileClassName={tileClassName} tileIcon={TileIcon} />}
    >
      {label}
    </SoftPill>
  );
};